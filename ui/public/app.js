'use strict';
/* LoopIdempotency learning UI. Plain browser script: no dependencies, no network except this local server. */

const $ = (selector, root = document) => root.querySelector(selector);
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  }
  for (const child of children) if (child != null) node.append(child);
  return node;
}
async function api(path, body) {
  const response = await fetch(path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}
const sleep = ms => new Promise(done => setTimeout(done, ms));
const money = cents => `$${(cents / 100).toFixed(2)}`;
const clock = ms => new Date(ms).toLocaleTimeString([], { hour12: false });

/* ---------- plain-English meanings ---------- */
const OUTCOMES = {
  EXECUTED: ['b-ok', 'The tool ran for real and the refund was issued. The receipt was saved.'],
  REPLAYED: ['b-info', 'Not run again. The saved receipt was handed back instead.'],
  CONFLICT: ['b-bad', 'Refused. This refund ID was already used with different details, so the request cannot be trusted.'],
  BLOCKED: ['b-bad', 'Refused, nothing was run. An earlier attempt is still running, or its outcome is unclear, or it failed and a person has not yet allowed a retry.'],
  UNKNOWN: ['b-warn', 'The attempt errored or timed out. The guard cannot tell whether the refund happened, so it locked this operation for a person to check.'],
  CONFIRMED_FAILURE: ['b-warn', 'The backend proved that nothing happened, so the record is FAILED. Even so, a person must allow a retry.'],
  STALE: ['b-bad', 'The record changed while this attempt was running, so the attempt was discarded.'],
  STORAGE: ['b-bad', 'The record book failed. The guard stopped rather than guess.'],
  AUDIT: ['b-bad', 'The audit callback failed. The guard reports it and never reruns anything.'],
  INVALID_INPUT: ['b-bad', 'The input was not accepted.'],
  ERROR: ['b-bad', 'Unexpected error.'],
  DONE: ['b-ok', 'Done.'],
  NOT_FOUND: ['b-bad', 'There is no such record.'],
};
const STATES = {
  IN_PROGRESS: ['b-run', 'Working on it', 'The tool is running. Repeats are blocked until it finishes.'],
  COMPLETED: ['b-ok', 'Done, receipt saved', 'Repeats of this request get the saved receipt.'],
  FAILED: ['b-warn', 'Proven: nothing happened', 'Retries stay blocked until a person releases this record.'],
  UNKNOWN: ['b-bad', 'Cannot tell what happened', 'Locked. A person must check the real system. Compare with the fake ledger on this page.'],
};
const BEHAVIORS = {
  succeed: 'works',
  'confirmed-failure': 'fails with proof',
  'error-after-effect': 'refunds then drops connection',
  'error-before-effect': 'drops connection first',
  slow: 'too slow',
};

/* ---------- experiments ---------- */
const note = text => ({ note: text });
const send = (spec = {}) => ({ send: spec });
const op = (action, label) => ({ op: action, label });
const EXPERIMENTS = [
  { title: 'Send the same refund twice', blurb: 'The classic retry. The second request gets the saved receipt.',
    steps: [note('Customer acme asks for a $10.00 refund.'), send(), note('The agent retries the identical request.'), send(),
      note('Look at the fake ledger: only one refund happened.')] },
  { title: 'Same refund ID, different amount', blurb: 'Reusing an ID for something else is refused.',
    steps: [send({ amount: 1000 }), note('Now the same refund ID arrives asking for $50.00.'), send({ amount: 5000 })] },
  { title: '10 requests at the same instant', blurb: 'Only one may run. The other nine are blocked.',
    steps: [note('Ten identical requests arrive together.'), send({ copies: 10 }), note('One ran, nine were stopped. One refund in the ledger.')] },
  { title: 'Two customers, same refund ID', blurb: 'Customers are isolated, so both run.',
    steps: [send({ tenant: 'acme' }), send({ tenant: 'globex' }), note('Different customers never share records, so both refunds are legitimate.')] },
  { title: 'Backend crashes after refunding', blurb: 'The refund happened but we never heard back. Retry is blocked.',
    steps: [note('The payment backend issues the refund, then the connection drops before replying.'), send({ behavior: 'error-after-effect' }),
      note('The agent retries. If the guard allowed this, the customer would be paid twice.'), send(),
      note('Check the ledger: one refund really happened. The record is UNKNOWN. Use the operator buttons on the record card to settle it.')] },
  { title: 'Backend proves nothing happened', blurb: 'FAILED needs a person to allow the retry.',
    steps: [send({ behavior: 'confirmed-failure' }), note('Even after proven failure, an automatic retry is refused.'), send(),
      op('release', 'A person releases the failed record to allow a retry.'), send({}), note('Now the retry ran.')] },
  { title: 'Backend is too slow (timeout)', blurb: 'The guard gives up, but the backend keeps going.',
    steps: [note('The backend takes longer than the timeout.'), send({ behavior: 'slow' }),
      note('The guard gave up and locked the operation. Waiting to see what the backend did...'), { wait: 'late-effect' },
      note('The refund happened after the guard gave up. A timeout cannot cancel work, which is why UNKNOWN needs a human.'), send()] },
  { title: 'An operator guesses wrong', blurb: 'How a double refund can still happen, and why evidence matters.',
    steps: [send({ behavior: 'error-after-effect' }), note('The record is UNKNOWN. An impatient operator assumes nothing happened, without checking.'),
      op('reconcile-failed', 'Operator marks it FAILED without checking the payment system.'), op('release', 'Operator releases it.'),
      send(), note('A second refund went out. The guard trusted the operator. Only real evidence makes reconciliation safe.')] },
];

/* ---------- state ---------- */
let state = null;
let busy = false;
let refundCounter = (Date.now() % 9000) + 1000;

function setBusy(value) {
  busy = value;
  for (const el of document.querySelectorAll('#tab-try button, #tab-try input, #tab-try select')) el.disabled = value;
}

function addFeed(badgeClass, badgeText, headline, detail, kind) {
  const feed = $('#feed');
  $('.empty', feed)?.remove();
  const li = h('li', { class: kind || '' });
  fillFeed(li, badgeClass, badgeText, headline, detail);
  feed.prepend(li);
  return li;
}
function fillFeed(li, badgeClass, badgeText, headline, detail) {
  const head = h('div', { class: 'head' });
  if (badgeText) head.append(h('span', { class: `badge ${badgeClass}`, text: badgeText }));
  head.append(h('strong', { text: headline }), h('span', { class: 'time', text: clock(Date.now()) }));
  li.replaceChildren(head);
  if (detail) li.append(h('p', { text: detail }));
}

async function doSend(spec, refundId) {
  const body = { tenant: 'acme', amount: 1000, behavior: 'succeed', copies: 1, ...spec, refundId };
  const title = `Request: customer ${body.tenant}, ${refundId}, ${money(body.amount)}, backend ${BEHAVIORS[body.behavior]}` +
    (body.copies > 1 ? `, ${body.copies} at once` : '');
  const li = addFeed('b-run', 'SENDING', title, '');
  const { results } = await api('/api/run', body);
  const counts = new Map();
  for (const r of results) counts.set(r.outcome, (counts.get(r.outcome) || 0) + 1);
  if (results.length === 1) {
    const [cls, text] = OUTCOMES[results[0].outcome] || OUTCOMES.ERROR;
    fillFeed(li, cls, results[0].outcome, title, results[0].receiptId ? `${text} Receipt: ${results[0].receiptId}.` : text);
  } else {
    const summary = [...counts].map(([k, n]) => `${n} ${k}`).join(', ');
    const ran = counts.get('EXECUTED') || 0;
    li.replaceChildren(
      h('div', { class: 'head' },
        ...[...counts].map(([k, n]) => h('span', { class: `badge ${(OUTCOMES[k] || OUTCOMES.ERROR)[0]}`, text: `${k} x${n}` })),
        h('strong', { text: title }), h('span', { class: 'time', text: clock(Date.now()) })),
      h('p', { text: `${results.length} identical requests: ${summary}. ${ran === 1 ? 'Only one was allowed to run.' : ''}` }));
  }
  await refresh();
}

async function doOperator(action, tenant, refundId, label) {
  const names = { 'reconcile-completed': 'Operator marks it COMPLETED', 'reconcile-failed': 'Operator marks it FAILED', release: 'Operator releases the failed record' };
  const { code } = await api('/api/operator', { action, tenant, refundId });
  const [cls, text] = OUTCOMES[code] || OUTCOMES.ERROR;
  addFeed(cls, code, `${label || names[action]} (${tenant}, ${refundId})`, code === 'DONE' ? 'Recorded using the current token and version, as a real operator action would.' : text);
  await refresh();
}

async function runExperiment(experiment) {
  if (busy) return;
  setBusy(true);
  const refundId = `refund-${++refundCounter}`;
  let tenant = 'acme';
  try {
    addFeed('', '', `Experiment: ${experiment.title}`, `Using refund ID ${refundId}.`, 'note');
    for (const step of experiment.steps) {
      if (step.note) addFeed('', '', step.note, '', 'note');
      else if (step.send) { tenant = step.send.tenant || 'acme'; await doSend(step.send, refundId); }
      else if (step.op) await doOperator(step.op, 'acme', refundId, step.label);
      else if (step.wait) { await sleep(Math.max(0, state.settings.slowMs - state.settings.timeoutMs) + 500); await refresh(); }
      await sleep(250);
    }
  } catch (error) {
    addFeed('b-bad', 'ERROR', 'Something went wrong talking to the local server.', String(error.message || error));
  } finally { setBusy(false); }
}

/* ---------- rendering the live panels ---------- */
function render(s) {
  $('#s-timeout').textContent = `${s.settings.timeoutMs / 1000}s`;
  $('#s-lease').textContent = `${s.settings.leaseMs / 1000}s`;

  const records = $('#records');
  records.replaceChildren();
  if (!s.records.length) records.append(h('p', { class: 'empty-box', text: 'The book is empty. Send a request.' }));
  for (const r of s.records) {
    const [cls, label, meaning] = STATES[r.state];
    const card = h('div', { class: `record s-${r.state}` },
      h('h3', {}, h('span', { class: `badge ${cls}`, text: r.state }), h('span', { text: `${r.tenant} / ${r.refundId}` })),
      h('p', {}, h('strong', { text: `${label}. ` }), document.createTextNode(meaning)),
      h('p', { class: 'meta', text: `version ${r.version} · token ${r.token}… · hashed id ${r.hashedId}… · updated ${clock(r.updatedAt)}` + (r.result ? ` · saved receipt ${JSON.stringify(r.result)}` : '') }));
    if (r.state === 'UNKNOWN') {
      card.append(h('div', { class: 'ops' },
        h('p', { text: 'Operator actions. In real life: first make sure the old worker has stopped, then check the payment provider. Never guess.' }),
        h('div', { class: 'row' },
          h('button', { class: 'small', onclick: () => operate('reconcile-completed', r) , text: 'The refund did happen: mark COMPLETED' }),
          h('button', { class: 'small', onclick: () => operate('reconcile-failed', r), text: 'Nothing happened: mark FAILED' }))));
    } else if (r.state === 'FAILED') {
      card.append(h('div', { class: 'ops' },
        h('p', { text: 'Operator action. Releasing deletes this record so the operation may run again.' }),
        h('div', { class: 'row' }, h('button', { class: 'small', onclick: () => operate('release', r), text: 'Allow a retry (release)' }))));
    }
    records.append(card);
  }

  const ledger = $('#ledger');
  const perOp = new Map();
  for (const e of s.ledger) { const k = `${e.tenant}/${e.refundId}`; perOp.set(k, (perOp.get(k) || 0) + 1); }
  const dupes = [...perOp].filter(([, n]) => n > 1);
  ledger.replaceChildren(
    h('div', {}, h('span', { class: 'count', text: String(s.ledger.length) }), document.createTextNode(s.ledger.length === 1 ? ' refund really issued' : ' refunds really issued')));
  if (dupes.length) ledger.append(h('div', { class: 'warn', role: 'alert', text: `Duplicate refund: ${dupes.map(([k, n]) => `${k} was paid ${n} times`).join('; ')}.` }));
  if (s.ledger.length) ledger.append(h('ul', {}, ...s.ledger.map((e, i) => h('li', { text: `#${i + 1} ${e.tenant} / ${e.refundId} · ${money(e.amount)} · ${e.receiptId} · ${clock(e.at)}` }))));

  const events = $('#events');
  events.replaceChildren(...s.events.slice().reverse().map(e => h('li', { text: `${clock(e.timestamp)}  ${e.reason.padEnd(17)} -> ${e.state.padEnd(11)} ${e.id}…` })));
  if (!s.events.length) events.append(h('li', { text: 'No events yet.' }));
}

async function operate(action, r) {
  if (busy) return;
  setBusy(true);
  try { await doOperator(action, r.tenant, r.refundId); } finally { setBusy(false); }
}
let lastSignature = '';
async function refresh() {
  state = await api('/api/state');
  const signature = JSON.stringify({ ...state, now: 0 });
  if (signature === lastSignature) return; // avoid re-rendering (and stealing focus) when nothing changed
  lastSignature = signature;
  render(state);
}

/* ---------- markdown (small, safe: everything is escaped) ---------- */
let docIndex = [];
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function docForHref(href) {
  const clean = href.split('#')[0].replace(/^(\.\/|\.\.\/)+/, '');
  return clean ? docIndex.find(d => d.file === clean || d.file.endsWith(`/${clean}`)) : undefined;
}
function inline(src) {
  const codes = [];
  let t = src.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  t = esc(t);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => {
    if (/^https:\/\//.test(href)) return `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    const doc = docForHref(href);
    return doc ? `<a href="#docs/${doc.id}">${text}</a>` : text;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?![*\w])/g, '$1<em>$2</em>');
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`);
}
const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
const startsBlock = line => /^(```|#{1,6}\s|>|\s*([-*]|\d+\.)\s|\|)/.test(line);
function markdown(source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      const buf = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) buf.push(lines[i]);
      i++;
      if (lang === 'mermaid') out.push('<p class="diagram-src">Diagram source (Mermaid). The Start here tab draws the state diagram for you.</p>');
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
    } else if (!line.trim()) { i++; }
    else if (/^#{1,6}\s/.test(line)) {
      const m = /^(#{1,6})\s+(.*)$/.exec(line);
      out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); i++;
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr>'); i++; }
    else if (line.startsWith('|') && /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1] || '') && /-/.test(lines[i + 1] || '')) {
      const head = cells(line);
      i += 2;
      const rows = [];
      for (; i < lines.length && lines[i].startsWith('|'); i++) rows.push(cells(lines[i]));
      out.push(`<table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    } else if (line.startsWith('>')) {
      const buf = [];
      for (; i < lines.length && lines[i].startsWith('>'); i++) buf.push(lines[i].replace(/^>\s?/, ''));
      out.push(`<blockquote>${inline(buf.join(' '))}</blockquote>`);
    } else if (/^\s*([-*]|\d+\.)\s/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      for (; i < lines.length && lines[i].trim() && !(startsBlock(lines[i]) && !/^\s*([-*]|\d+\.)\s/.test(lines[i])); i++) {
        const m = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(lines[i]);
        if (m) items.push(m[1]); else items[items.length - 1] += ` ${lines[i].trim()}`;
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map(t => `<li>${inline(t)}</li>`).join('')}</${tag}>`);
    } else {
      const buf = [];
      for (; i < lines.length && lines[i].trim() && !(buf.length && startsBlock(lines[i])); i++) buf.push(lines[i].trim());
      out.push(`<p>${inline(buf.join(' '))}</p>`);
    }
  }
  return out.join('\n');
}

/* ---------- docs tab ---------- */
async function showDocs(id) {
  if (!docIndex.length) {
    docIndex = await api('/api/docs');
    const list = $('#doc-list');
    let group = '';
    for (const d of docIndex) {
      if (d.group !== group) { group = d.group; list.append(h('h3', { text: group })); }
      list.append(h('a', { href: `#docs/${d.id}`, 'data-doc': d.id, text: d.title }));
    }
  }
  const chosen = docIndex.find(d => d.id === id) || docIndex[0];
  for (const a of document.querySelectorAll('#doc-list a')) {
    if (a.dataset.doc === chosen.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const doc = await api(`/api/docs/${chosen.id}`);
  $('#doc-body').innerHTML = markdown(doc.text);
  window.scrollTo(0, 0);
}

/* ---------- routing ---------- */
const TABS = ['start', 'try', 'docs'];
async function route() {
  const [name, arg] = location.hash.slice(1).split('/');
  const tab = TABS.includes(name) ? name : 'start';
  for (const t of TABS) $(`#tab-${t}`).hidden = t !== tab;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  try {
    if (tab === 'docs') await showDocs(arg);
    else if (tab === 'try') await refresh();
    else window.scrollTo(0, 0);
  } catch (error) { console.error(error); }
}

function init() {
  const grid = $('#experiments');
  for (const e of EXPERIMENTS) grid.append(h('button', { class: 'exp', type: 'button', onclick: () => runExperiment(e) }, h('strong', { text: e.title }), h('span', { text: e.blurb })));
  $('#send-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const f = new FormData(event.target);
    setBusy(true);
    try {
      await doSend({ tenant: f.get('tenant'), amount: Number(f.get('amount')), behavior: f.get('behavior'), copies: Number(f.get('copies')) }, f.get('refundId'));
    } catch (error) { addFeed('b-bad', 'ERROR', 'The server refused this input.', String(error.message || error)); }
    finally { setBusy(false); }
  });
  $('#reset').addEventListener('click', async () => {
    if (busy) return;
    await api('/api/reset', {});
    lastSignature = '';
    $('#feed').replaceChildren(h('li', { class: 'empty', text: 'Nothing yet. Run an experiment.' }));
    await refresh();
  });
  window.addEventListener('hashchange', route);
  setInterval(() => { if (!busy && !document.hidden && !$('#tab-try').hidden) refresh().catch(() => {}); }, 2000);
  route();
}
init();

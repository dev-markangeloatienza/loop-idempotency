import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { Server } from 'node:http';
import { createUiServer } from '../ui/server.js';

interface Reply { status: number; text: string; json: <T = unknown>() => T }
interface StateView {
  records: Array<{ state: string; token: string; hashedId: string }>;
  ledger: unknown[];
  events: unknown[];
}
type Call = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<Reply>;
const fast = { leaseMs: 2_000, timeoutMs: 150, slowMs: 400, workMs: 30 };

async function withServer(fn: (call: Call, port: number) => Promise<void>): Promise<void> {
  const server: Server = createUiServer(fast);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;
  const call: Call = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request({ host: '127.0.0.1', port, method, path, headers: {
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }), ...headers } }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text, json: <T>() => JSON.parse(text) as T }));
    });
    req.on('error', reject);
    req.end(payload);
  });
  try { await fn(call, port); } finally { await new Promise(done => server.close(done)); }
}
const run = (call: Call, over: Record<string, unknown> = {}) =>
  call('POST', '/api/run', { tenant: 'acme', refundId: 'r1', amount: 1000, behavior: 'succeed', copies: 1, ...over }).then(r => ({ status: r.status, results: r.json<{ results: Array<{ outcome: string; receiptId: string | null }> }>().results }));
const state = async (call: Call) => (await call('GET', '/api/state')).json<StateView>();

test('UI replays a completed refund and the ledger shows exactly one', () => withServer(async call => {
  assert.equal((await run(call)).results[0]?.outcome, 'EXECUTED');
  const again = (await run(call)).results[0];
  assert.equal(again?.outcome, 'REPLAYED');
  assert.equal(again?.receiptId, 'receipt-1');
  const s = await state(call);
  assert.equal(s.ledger.length, 1);
  assert.equal(s.records[0]?.state, 'COMPLETED');
}));

test('UI: changed amount conflicts, tenants are isolated', () => withServer(async call => {
  await run(call);
  assert.equal((await run(call, { amount: 2000 })).results[0]?.outcome, 'CONFLICT');
  assert.equal((await run(call, { tenant: 'globex' })).results[0]?.outcome, 'EXECUTED');
  assert.equal((await state(call)).ledger.length, 2);
}));

test('UI: ten simultaneous requests run once and block nine', () => withServer(async call => {
  const { results } = await run(call, { copies: 10 });
  assert.equal(results.filter(r => r.outcome === 'EXECUTED').length, 1);
  assert.equal(results.filter(r => r.outcome === 'BLOCKED').length, 9);
  assert.equal((await state(call)).ledger.length, 1);
}));

test('UI: uncertain outcome blocks retries; operator reconcile uses fenced inspection', () => withServer(async call => {
  assert.equal((await run(call, { behavior: 'error-after-effect' })).results[0]?.outcome, 'UNKNOWN');
  assert.equal((await run(call)).results[0]?.outcome, 'BLOCKED');
  assert.equal((await state(call)).ledger.length, 1);
  const op = { tenant: 'acme', refundId: 'r1' };
  assert.deepEqual((await call('POST', '/api/operator', { action: 'release', ...op })).json(), { ok: false, code: 'STALE' });
  assert.deepEqual((await call('POST', '/api/operator', { action: 'reconcile-completed', ...op })).json(), { ok: true, code: 'DONE' });
  assert.equal((await run(call)).results[0]?.outcome, 'REPLAYED');
  assert.equal((await state(call)).ledger.length, 1);
  assert.deepEqual((await call('POST', '/api/operator', { action: 'release', tenant: 'acme', refundId: 'missing' })).json(), { ok: false, code: 'NOT_FOUND' });
}));

test('UI: confirmed failure needs an explicit release before retry', () => withServer(async call => {
  assert.equal((await run(call, { behavior: 'confirmed-failure' })).results[0]?.outcome, 'CONFIRMED_FAILURE');
  assert.equal((await run(call)).results[0]?.outcome, 'BLOCKED');
  assert.equal((await call('POST', '/api/operator', { action: 'release', tenant: 'acme', refundId: 'r1' })).json<{ ok: boolean }>().ok, true);
  assert.equal((await run(call)).results[0]?.outcome, 'EXECUTED');
}));

test('UI: timeout locks the operation while the late effect still happens', () => withServer(async call => {
  assert.equal((await run(call, { behavior: 'slow' })).results[0]?.outcome, 'UNKNOWN');
  assert.equal((await state(call)).ledger.length, 0);
  await new Promise(r => setTimeout(r, 450));
  const s = await state(call);
  assert.equal(s.ledger.length, 1);
  assert.equal(s.records[0]?.state, 'UNKNOWN');
  assert.equal((await run(call)).results[0]?.outcome, 'BLOCKED');
}));

test('UI: state exposes no raw secrets and reset clears everything', () => withServer(async call => {
  await run(call);
  const text = (await call('GET', '/api/state')).text;
  assert.ok(!text.includes('synthetic-ui-secret'));
  const s = JSON.parse(text) as StateView;
  assert.equal(s.records[0]?.token.length, 8);
  assert.equal(s.records[0]?.hashedId.length, 16);
  await call('POST', '/api/reset', {});
  const after = await state(call);
  assert.deepEqual([after.records.length, after.ledger.length, after.events.length], [0, 0, 0]);
}));

test('UI: input validation rejects malformed or oversized requests', () => withServer(async call => {
  for (const bad of [{ tenant: '../x' }, { refundId: '' }, { amount: 0 }, { amount: 1.5 }, { copies: 11 }, { behavior: 'nope' }]) {
    assert.equal((await call('POST', '/api/run', { tenant: 'acme', refundId: 'r1', amount: 1, behavior: 'succeed', copies: 1, ...bad })).status, 400);
  }
  assert.equal((await call('POST', '/api/run', { pad: 'x'.repeat(5000) })).status, 400);
  assert.equal((await call('POST', '/api/run', undefined, { 'Content-Type': 'text/plain' })).status, 400);
  assert.equal((await call('PUT', '/api/run', {})).status, 405);
  assert.equal((await call('GET', '/nope')).status, 404);
  assert.equal((await state(call)).records.length, 0);
}));

test('UI: foreign Host and Origin headers are refused', () => withServer(async (call, port) => {
  assert.equal((await call('GET', '/api/state', undefined, { Host: 'evil.example' })).status, 403);
  assert.equal((await call('GET', '/api/state', undefined, { Host: `localhost:${port}` })).status, 200);
  assert.equal((await call('POST', '/api/reset', {}, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await call('POST', '/api/reset', {}, { Origin: `http://127.0.0.1:${port}` })).status, 200);
}));

test('UI serves the page with a strict CSP and only allowlisted documents', () => withServer(async call => {
  const page = await call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.text, /LoopIdempotency/);
  assert.ok(!/<script(?![^>]*src=)/.test(page.text) && !/ style=/.test(page.text), 'no inline script or style that the CSP would block');
  const docs = (await call('GET', '/api/docs')).json<Array<{ id: string; file: string }>>();
  assert.ok(docs.length >= 10);
  for (const d of docs) {
    const body = await call('GET', `/api/docs/${d.id}`);
    assert.equal(body.status, 200, d.file);
    assert.ok(body.json<{ text: string }>().text.length > 20, d.file);
  }
  for (const probe of ['/api/docs/../package.json', '/api/docs/%2e%2e%2fpackage.json', '/api/docs/readme.md', '/../package.json', '/%2e%2e/package.json', '/ui/server.ts']) {
    assert.equal((await call('GET', probe)).status, 404, probe);
  }
}));

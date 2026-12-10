import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ConfirmedFailure, IdempotencyError, IdempotencyExecutor, InMemoryIdempotencyStore } from '../src/index.js';
import type { ExecutionRecord, JsonValue } from '../src/index.js';

/**
 * Local learning UI. Developer tool only: it is not part of the published package, binds to
 * loopback, holds synthetic data in memory and drives the public IdempotencyExecutor.
 */
export interface UiOptions {
  /** Repository root containing README.md, specs/, docs/ and ui/public. Defaults to the working directory. */
  root?: string;
  leaseMs?: number;
  timeoutMs?: number;
  /** How long the "slow" simulated backend takes; should exceed timeoutMs to show a timeout. */
  slowMs?: number;
  /** How long a normal simulated backend call takes, so simultaneous requests visibly overlap. */
  workMs?: number;
}

const DOCS = [
  { id: 'readme', group: 'Start', title: 'README: full reference', file: 'README.md' },
  { id: 'project', group: 'Start', title: 'Project brief', file: 'PROJECT.md' },
  { id: 'architecture', group: 'How it works', title: 'Architecture', file: 'docs/architecture.md' },
  { id: 'design', group: 'How it works', title: 'Design and failure model', file: 'specs/design.md' },
  { id: 'openloops', group: 'How it works', title: 'OpenLoops analysis', file: 'docs/openloops-analysis.md' },
  { id: 'requirements', group: 'Specifications', title: 'Requirements', file: 'specs/requirements.md' },
  { id: 'acceptance', group: 'Specifications', title: 'Acceptance criteria', file: 'specs/acceptance-criteria.md' },
  { id: 'tasks', group: 'Specifications', title: 'Task checklist', file: 'specs/tasks.md' },
  { id: 'constitution', group: 'Specifications', title: 'Constitution', file: 'specs/constitution.md' },
  { id: 'security', group: 'Safety and release', title: 'Security policy', file: 'SECURITY.md' },
  { id: 'dependencies', group: 'Safety and release', title: 'Dependency security review', file: 'docs/dependency-security-review.md' },
  { id: 'review', group: 'Safety and release', title: 'Independent review', file: 'docs/review.md' },
  { id: 'publishing', group: 'Safety and release', title: 'Release guide', file: 'docs/publishing.md' },
  { id: 'final-report', group: 'Safety and release', title: 'Final report', file: 'docs/final-report.md' },
  { id: 'changelog', group: 'Safety and release', title: 'Changelog', file: 'CHANGELOG.md' },
] as const;

const STATIC: Record<string, { file: string; type: string }> = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
  '/style.css': { file: 'style.css', type: 'text/css; charset=utf-8' },
};

const BEHAVIORS = ['succeed', 'confirmed-failure', 'error-after-effect', 'error-before-effect', 'slow'] as const;
type Behavior = typeof BEHAVIORS[number];
const ACTIONS = ['reconcile-completed', 'reconcile-failed', 'release'] as const;
type Action = typeof ACTIONS[number];

const OPERATION = 'issue_refund:v1';
const SECRET = 'synthetic-ui-secret-never-use-in-production';
const MAX_BODY = 4096;
const NAME = /^[A-Za-z0-9._:-]{1,64}$/;

interface LedgerEntry { tenant: string; refundId: string; amount: number; receiptId: string; at: number }
interface Outcome { outcome: string; ok: boolean; receiptId: string | null }
class BadRequest extends Error {}

const sleep = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));

class Simulator {
  private store = new InMemoryIdempotencyStore();
  private executor!: IdempotencyExecutor;
  private ledger: LedgerEntry[] = [];
  private events: Array<{ seq: number; id: string; state: string; reason: string; timestamp: number }> = [];
  private seen = new Map<string, { tenant: string; refundId: string }>();
  private seq = 0;
  constructor(private readonly cfg: { leaseMs: number; timeoutMs: number; slowMs: number; workMs: number }) { this.reset(); }

  reset(): void {
    this.store = new InMemoryIdempotencyStore();
    this.ledger = [];
    this.events = [];
    this.seen = new Map();
    this.seq = 0;
    const events = this.events;
    this.executor = new IdempotencyExecutor({
      store: this.store,
      hashSecret: SECRET,
      leaseMs: this.cfg.leaseMs,
      timeoutMs: this.cfg.timeoutMs,
      ttlMs: 3_600_000,
      onEvent: e => {
        events.push({ seq: ++this.seq, id: e.id.slice(0, 12), state: e.state, reason: e.reason, timestamp: e.timestamp });
        if (events.length > 200) events.shift();
      },
    });
  }

  private remember(tenant: string, refundId: string): void { this.seen.set(`${tenant}\u0000${refundId}`, { tenant, refundId }); }

  async run(tenant: string, refundId: string, amount: number, behavior: Behavior, copies: number): Promise<Outcome[]> {
    this.remember(tenant, refundId);
    const ledger = this.ledger; // a reset must not let a slow old backend write into a fresh ledger
    const key = { tenantId: tenant, operation: OPERATION, operationId: refundId };
    const effect = (): string => {
      const receiptId = `receipt-${ledger.length + 1}`;
      ledger.push({ tenant, refundId, amount, receiptId, at: Date.now() });
      return receiptId;
    };
    const one = async (): Promise<Outcome> => {
      let ran = false;
      try {
        const result = await this.executor.execute(key, { amount }, async () => {
          ran = true;
          await sleep(behavior === 'slow' ? this.cfg.slowMs : this.cfg.workMs);
          if (behavior === 'confirmed-failure') throw new ConfirmedFailure();
          if (behavior === 'error-before-effect') throw new Error('synthetic: backend connection dropped');
          const receiptId = effect();
          if (behavior === 'error-after-effect') throw new Error('synthetic: connection dropped after the refund was made');
          return { data: { receiptId } };
        });
        const data = (result.data as { receiptId?: unknown });
        return { outcome: ran ? 'EXECUTED' : 'REPLAYED', ok: true, receiptId: typeof data.receiptId === 'string' ? data.receiptId : null };
      } catch (error) {
        return { outcome: error instanceof IdempotencyError ? error.code : 'ERROR', ok: false, receiptId: null };
      }
    };
    return Promise.all(Array.from({ length: copies }, one));
  }

  async operator(action: Action, tenant: string, refundId: string): Promise<{ ok: boolean; code: string }> {
    const key = { tenantId: tenant, operation: OPERATION, operationId: refundId };
    try {
      const record = await this.executor.inspect(key);
      if (!record) return { ok: false, code: 'NOT_FOUND' };
      const expected = { token: record.token, version: record.version };
      if (action === 'release') await this.executor.releaseFailed(key, expected);
      else if (action === 'reconcile-failed') await this.executor.reconcile(key, expected, { state: 'FAILED', workerStopped: true });
      else await this.executor.reconcile(key, expected, { state: 'COMPLETED', result: { data: { receiptId: 'receipt-confirmed-by-operator' } }, workerStopped: true });
      return { ok: true, code: 'DONE' };
    } catch (error) {
      return { ok: false, code: error instanceof IdempotencyError ? error.code : 'ERROR' };
    }
  }

  async snapshot(): Promise<Record<string, unknown>> {
    const records: unknown[] = [];
    for (const { tenant, refundId } of this.seen.values()) {
      const r: ExecutionRecord | undefined = await this.executor.inspect({ tenantId: tenant, operation: OPERATION, operationId: refundId });
      if (!r) continue;
      records.push({
        tenant, refundId, hashedId: r.id.slice(0, 16), state: r.state, version: r.version, token: r.token.slice(0, 8),
        updatedAt: r.updatedAt, leaseExpiresAt: r.leaseExpiresAt, expiresAt: r.expiresAt ?? null, result: (r.result ?? null) as JsonValue,
      });
    }
    return { now: Date.now(), settings: this.cfg, records, ledger: this.ledger, events: this.events.slice(-60) };
  }
}

function send(res: ServerResponse, status: number, body: string | Buffer, type: string): void {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(body);
}
const json = (res: ServerResponse, status: number, value: unknown): void => send(res, status, JSON.stringify(value), 'application/json; charset=utf-8');

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) throw new BadRequest();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > MAX_BODY) throw new BadRequest();
    chunks.push(buffer);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new BadRequest(); }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new BadRequest();
  return parsed as Record<string, unknown>;
}
function name(value: unknown): string {
  if (typeof value !== 'string' || !NAME.test(value)) throw new BadRequest();
  return value;
}
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  const match = allowed.find(item => item === value);
  if (match === undefined) throw new BadRequest();
  return match;
}

export function createUiServer(options: UiOptions = {}): Server {
  const root = resolve(options.root ?? process.cwd());
  const timeoutMs = options.timeoutMs ?? 1_500;
  const sim = new Simulator({ leaseMs: options.leaseMs ?? 10_000, timeoutMs, slowMs: options.slowMs ?? timeoutMs * 2, workMs: options.workMs ?? 150 });

  const server = createServer((req, res) => {
    void handle(req, res).catch(error => {
      if (error instanceof BadRequest) json(res, 400, { error: 'Bad request' });
      else json(res, 500, { error: 'Internal error' });
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    // Reject DNS-rebinding and cross-site use: only the exact loopback origins may talk to this server.
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!hosts.includes(req.headers.host ?? '')) return json(res, 403, { error: 'Forbidden host' });
    const method = req.method ?? 'GET';
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (method === 'POST') {
      const origin = req.headers.origin;
      if (origin !== undefined && !hosts.map(h => `http://${h}`).includes(origin)) return json(res, 403, { error: 'Forbidden origin' });
    } else if (method !== 'GET') return json(res, 405, { error: 'Method not allowed' });

    if (method === 'GET') {
      const asset = Object.hasOwn(STATIC, path) ? STATIC[path] : undefined;
      if (asset) return send(res, 200, await readFile(resolve(root, 'ui/public', asset.file)), asset.type);
      if (path === '/api/state') return json(res, 200, await sim.snapshot());
      if (path === '/api/docs') return json(res, 200, DOCS.map(({ id, group, title, file }) => ({ id, group, title, file })));
      const doc = path.startsWith('/api/docs/') ? DOCS.find(d => d.id === path.slice('/api/docs/'.length)) : undefined;
      if (doc) return json(res, 200, { id: doc.id, title: doc.title, text: await readFile(resolve(root, doc.file), 'utf8') });
      return json(res, 404, { error: 'Not found' });
    }

    if (path === '/api/reset') { await readJson(req); sim.reset(); return json(res, 200, { ok: true }); }
    if (path === '/api/run') {
      const body = await readJson(req);
      const amount = body['amount'];
      const copies = body['copies'];
      if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > 1_000_000) throw new BadRequest();
      if (typeof copies !== 'number' || !Number.isInteger(copies) || copies < 1 || copies > 10) throw new BadRequest();
      const results = await sim.run(name(body['tenant']), name(body['refundId']), amount, oneOf(body['behavior'], BEHAVIORS), copies);
      return json(res, 200, { results });
    }
    if (path === '/api/operator') {
      const body = await readJson(req);
      return json(res, 200, await sim.operator(oneOf(body['action'], ACTIONS), name(body['tenant']), name(body['refundId'])));
    }
    return json(res, 404, { error: 'Not found' });
  }
  return server;
}

if (process.argv[1]?.endsWith('/server.js')) {
  const flag = process.argv.indexOf('--port');
  const port = flag > 0 ? Number(process.argv[flag + 1]) : 4173;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid --port');
  const server = createUiServer();
  server.once('error', error => { console.error(`Cannot start the UI: ${(error as NodeJS.ErrnoException).code ?? 'error'}. Try --port <number>.`); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    const actual = typeof address === 'object' && address ? address.port : port;
    console.log(`LoopIdempotency guide is running (local only, synthetic data).\nOpen: http://127.0.0.1:${actual}\nStop: press Ctrl+C`);
  });
}

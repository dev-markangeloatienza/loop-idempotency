import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IdempotencyExecutor, InMemoryIdempotencyStore, IdempotencyError, ConfirmedFailure, operationIdentity, canonicalJson } from '../src/index.js';
import type { ExecutionEvent, IdempotencyStore, ExecutorOptions } from '../src/index.js';
const secret = 'synthetic-test-secret-not-for-production';
const key = { tenantId: 'tenant-a', operation: 'refund', operationId: 'refund-a' };
const payload = { amount: 100, orderId: 'synthetic-order' };
const code = (expected: string) => (e: unknown) => e instanceof IdempotencyError && e.code === expected && e.retryable === false;
function fixture(options: Partial<ExecutorOptions> = {}) {
  const store = new InMemoryIdempotencyStore();
  return { store, executor: new IdempotencyExecutor({ store, hashSecret: secret, ...options }) };
}
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }

test('first call and duplicate return independent copies; handler runs once', async () => {
  const { executor } = fixture(); let count = 0;
  const handler = async () => ({ refund: ++count });
  const a = await executor.execute(key, payload, handler); a.refund = 9;
  assert.deepEqual(await executor.execute(key, payload, handler), { refund: 1 });
  assert.equal(count, 1);
});
test('tenant, operation and operation ID are isolated', async () => {
  const { executor } = fixture(); let count = 0;
  for (const k of [key, { ...key, tenantId: 'b' }, { ...key, operationId: 'b' }, { ...key, operation: 'b' }]) await executor.execute(k, payload, async () => ++count);
  assert.equal(count, 4);
});
test('conflicting payload rejected before execution, including in progress', async () => {
  const { executor } = fixture(); const gate = deferred<number>();
  const first = executor.execute(key, payload, () => gate.promise);
  await assert.rejects(executor.execute(key, { ...payload, amount: 101 }, async () => 99), code('CONFLICT'));
  gate.resolve(1); await first;
  await assert.rejects(executor.execute(key, { amount: 102 }, async () => 99), code('CONFLICT'));
});
test('100 simultaneous requests acquire once', async () => {
  const { executor } = fixture(); const gate = deferred<number>(); let count = 0;
  const jobs = Array.from({ length: 100 }, () => executor.execute(key, payload, async () => { count++; return gate.promise; }));
  const done = Promise.allSettled(jobs);
  await new Promise(r => setImmediate(r));
  assert.equal(count, 1); gate.resolve(7);
  const results = await done;
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter(r => r.status === 'rejected' && code('BLOCKED')(r.reason)).length, 99);
});
test('confirmed failure requires explicit release and stale token cannot release replacement', async () => {
  const { executor } = fixture();
  await assert.rejects(executor.execute(key, payload, async () => { throw new ConfirmedFailure(); }), code('CONFIRMED_FAILURE'));
  const record = (await executor.inspect(key))!; assert.equal(record.state, 'FAILED');
  await assert.rejects(executor.execute(key, payload, async () => 1), code('BLOCKED'));
  await executor.releaseFailed(key, record);
  assert.equal(await executor.execute(key, payload, async () => 2), 2);
  await assert.rejects(executor.releaseFailed(key, record), code('STALE'));
});
test('arbitrary exception is sanitized UNKNOWN, never auto-retried', async () => {
  const { executor } = fixture(); let count = 0;
  await assert.rejects(executor.execute(key, payload, async () => { count++; throw new Error('secret-password'); }), code('UNKNOWN'));
  const record = (await executor.inspect(key))!; assert.equal(record.state, 'UNKNOWN');
  assert.ok(!JSON.stringify(record).includes('secret-password'));
  await assert.rejects(executor.execute(key, payload, async () => ++count), code('BLOCKED'));
  assert.equal(count, 1);
});
test('unknown result reconciled using downstream evidence; stale reconciliation rejected', async () => {
  const { executor } = fixture();
  await assert.rejects(executor.execute(key, payload, async () => { throw new Error(); }));
  const record = (await executor.inspect(key))!;
  await executor.reconcile(key, record, { state: 'COMPLETED', result: { refunded: true }, workerStopped: true });
  assert.deepEqual(await executor.execute(key, payload, async () => null), { refunded: true });
  await assert.rejects(executor.reconcile(key, record, { state: 'FAILED', workerStopped: true }), code('STALE'));
});
test('unknown can become confirmed failure only by explicit reconciliation', async () => {
  const { executor } = fixture();
  await assert.rejects(executor.execute(key, payload, async () => { throw new Error(); }));
  await executor.reconcile(key, (await executor.inspect(key))!, { state: 'FAILED', workerStopped: true });
  await executor.releaseFailed(key, (await executor.inspect(key))!);
  assert.equal(await executor.execute(key, payload, async () => 3), 3);
});
test('completed expiration permits execution at TTL boundary', async () => {
  let now = 100; const { executor } = fixture({ now: () => now, ttlMs: 10 }); let count = 0;
  const run = () => executor.execute(key, payload, async () => ++count);
  assert.equal(await run(), 1); now = 109; assert.equal(await run(), 1); now = 110; assert.equal(await run(), 2);
});
test('expired lease becomes UNKNOWN and fences a late worker', async () => {
  let now = 0; const { executor } = fixture({ now: () => now, leaseMs: 1000 }); const gate = deferred<number>();
  const work = executor.execute(key, payload, () => gate.promise);
  await new Promise(r => setImmediate(r)); now = 1000;
  await assert.rejects(executor.execute(key, payload, async () => 2), code('BLOCKED'));
  assert.equal((await executor.inspect(key))!.state, 'UNKNOWN');
  gate.resolve(1); await assert.rejects(work, code('STALE'));
  now = 1e10; await assert.rejects(executor.execute(key, payload, async () => 3), code('BLOCKED'));
});
test('timeout leaves UNKNOWN even after original promise succeeds', async () => {
  const { executor } = fixture({ timeoutMs: 10, leaseMs: 1000 }); const gate = deferred<number>();
  await assert.rejects(executor.execute(key, payload, () => gate.promise), code('UNKNOWN'));
  gate.resolve(1); await new Promise(r => setImmediate(r));
  assert.equal((await executor.inspect(key))!.state, 'UNKNOWN');
  await assert.rejects(executor.execute(key, payload, async () => 2), code('BLOCKED'));
});
test('canonical keys handle ordering, boundaries and tenant privacy', () => {
  assert.deepEqual(operationIdentity(key, { b: 2, a: 1 }, secret), operationIdentity(key, { a: 1, b: 2 }, secret));
  assert.notEqual(operationIdentity({ ...key, tenantId: 'a:b', operation: 'c' }, null, secret).id,
    operationIdentity({ ...key, tenantId: 'a', operation: 'b:c' }, null, secret).id);
  assert.match(operationIdentity(key, payload, secret).id, /^[0-9a-f]{64}$/);
});
test('invalid keys, secrets, durations and lossy JSON are rejected', async () => {
  const { executor } = fixture();
  for (const value of ['', ' ', 'x'.repeat(1025)]) await assert.rejects(executor.execute({ ...key, tenantId: value }, payload, async () => 0), code('INVALID_INPUT'));
  assert.throws(() => fixture({ hashSecret: 'short' }), code('INVALID_INPUT'));
  assert.throws(() => fixture({ ttlMs: 0 }), code('INVALID_INPUT'));
  assert.throws(() => fixture({ leaseMs: 1, timeoutMs: 2 }), code('INVALID_INPUT'));
  const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic;
  for (const value of [undefined, NaN, Infinity, 1n, new Date(), new Map(), cyclic, [undefined], new Array(1), { x: undefined }, { get x() { throw new Error('do not invoke'); } }]) assert.throws(() => canonicalJson(value), code('INVALID_INPUT'));
});
test('metadata and events exclude arguments, original key and exceptions', async () => {
  const events: ExecutionEvent[] = []; const { executor } = fixture({ onEvent: e => { events.push(e); } });
  await executor.execute(key, { authorization: 'synthetic-secret' }, async () => ({ receipt: 1 }));
  const serialized = JSON.stringify([await executor.inspect(key), events]);
  for (const value of ['synthetic-secret', 'authorization', 'tenant-a', 'refund-a', secret]) assert.ok(!serialized.includes(value));
  assert.deepEqual(Object.keys(events[0]!).sort(), ['id', 'reason', 'state', 'timestamp']);
});
test('store claim errors prevent side effects; completion errors block replay', async () => {
  const base = new InMemoryIdempotencyStore(); let calls = 0;
  const failClaim: IdempotencyStore = { claim: async () => { throw new Error('secret'); }, get: base.get.bind(base), compareAndSet: base.compareAndSet.bind(base), releaseFailed: base.releaseFailed.bind(base) };
  await assert.rejects(fixture({ store: failClaim }).executor.execute(key, payload, async () => ++calls), code('STORAGE'));
  assert.equal(calls, 0);
  const failCommit: IdempotencyStore = { ...failClaim, claim: base.claim.bind(base), compareAndSet: async () => { throw new Error('secret'); } };
  const executor = fixture({ store: failCommit }).executor;
  await assert.rejects(executor.execute(key, payload, async () => ++calls), code('STORAGE'));
  await assert.rejects(executor.execute(key, payload, async () => ++calls), code('BLOCKED'));
  assert.equal(calls, 1);
});
test('audit errors are explicit and never release claimed/completed operations', async () => {
  const { executor } = fixture({ onEvent: () => { throw new Error('secret'); } }); let calls = 0;
  await assert.rejects(executor.execute(key, payload, async () => ++calls), code('AUDIT')); assert.equal(calls, 0);
  await assert.rejects(executor.execute(key, payload, async () => ++calls), code('BLOCKED'));
  const second = fixture({ onEvent: e => { if (e.reason === 'COMPLETED') throw new Error(); } }).executor;
  await assert.rejects(second.execute(key, payload, async () => ++calls), code('AUDIT'));
  assert.equal(await second.execute(key, payload, async () => ++calls), 1);
});
test('record copies and compare-and-set reject stale or invalid transitions', async () => {
  const { executor, store } = fixture(); await executor.execute(key, payload, async () => ({ x: 1 }));
  const record = (await executor.inspect(key))!;
  (record.result as { x: number }).x = 9;
  assert.deepEqual((await executor.inspect(key))!.result, { x: 1 });
  assert.equal(await store.compareAndSet(record.id, record.token, record.version, { state: 'FAILED', now: Date.now() }), false);
  await assert.rejects(executor.releaseFailed(key, record), code('STALE'));
});
test('invalid result is UNKNOWN because handler may already have performed the effect', async () => {
  const { executor } = fixture();
  await assert.rejects(executor.execute(key, payload, async () => NaN), code('UNKNOWN'));
  assert.equal((await executor.inspect(key))!.state, 'UNKNOWN');
});
test('slow audit sink cannot start a handler after the lease expires', async () => {
  let now = 0; let calls = 0;
  const { executor } = fixture({ now: () => now, leaseMs: 100, onEvent: e => { if (e.reason === 'CLAIMED') now = 101; } });
  await assert.rejects(executor.execute(key, payload, async () => ++calls), code('STALE'));
  assert.equal(calls, 0); assert.equal((await executor.inspect(key))!.state, 'UNKNOWN');
});
test('late confirmed failure cannot claim FAILED after lease fencing', async () => {
  let now = 0; const events: ExecutionEvent[] = [];
  const { executor } = fixture({ now: () => now, leaseMs: 100, onEvent: e => { events.push(e); } });
  await assert.rejects(executor.execute(key, payload, async () => { now = 101; throw new ConfirmedFailure(); }), code('STALE'));
  assert.equal((await executor.inspect(key))!.state, 'UNKNOWN');
  assert.ok(!events.some(e => e.state === 'FAILED'));
});
test('default timeout remains blocked when expiry races the terminal write', async () => {
  const { executor } = fixture({ leaseMs: 10 });
  await assert.rejects(executor.execute(key, payload, () => new Promise<number>(() => {})), e => code('STALE')(e) || code('UNKNOWN')(e));
  assert.equal((await executor.inspect(key))!.state, 'UNKNOWN');
});

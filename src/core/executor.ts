import { randomUUID } from 'node:crypto';
import { ConfirmedFailure, IdempotencyError } from '../errors.js';
import type { ExecutionEvent, ExecutionRecord, ExecutorOptions, JsonValue, OperationKey } from '../types.js';
import type { Transition } from '../stores/store.js';
import { copyJson, operationIdentity } from './key.js';

class Deadline extends Error {}
class InvalidResult extends Error {}
const duration = (n: number): number => {
  if (!Number.isSafeInteger(n) || n <= 0 || n > 2_147_483_647) throw new IdempotencyError('INVALID_INPUT');
  return n;
};
export class IdempotencyExecutor {
  private readonly ttl: number;
  private readonly lease: number;
  private readonly timeout: number;
  private readonly now: () => number;
  constructor(private readonly options: ExecutorOptions) {
    this.ttl = duration(options.ttlMs ?? 86_400_000);
    this.lease = duration(options.leaseMs ?? 60_000);
    this.timeout = duration(options.timeoutMs ?? Math.max(1, Math.floor(this.lease * 0.8)));
    if (this.timeout > this.lease) throw new IdempotencyError('INVALID_INPUT');
    this.now = options.now ?? (() => Math.floor(performance.timeOrigin + performance.now()));
    operationIdentity({ tenantId: 'validation', operation: 'validation', operationId: 'validation' }, null, options.hashSecret);
  }
  private time(): number {
    const n = this.now();
    if (!Number.isSafeInteger(n) || n < 0 || n > Number.MAX_SAFE_INTEGER - 2_147_483_647) throw new IdempotencyError('INVALID_INPUT');
    return n;
  }
  private async storage<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch { throw new IdempotencyError('STORAGE'); }
  }
  private async emit(record: ExecutionRecord, reason: ExecutionEvent['reason'], state = record.state): Promise<void> {
    try { await this.options.onEvent?.({ id: record.id, state, timestamp: this.time(), reason }); }
    catch { throw new IdempotencyError('AUDIT'); }
  }
  async execute<R extends JsonValue>(key: OperationKey, payload: unknown, handler: () => Promise<R>): Promise<R> {
    const identity = operationIdentity(key, payload, this.options.hashSecret);
    const claim = await this.storage(() => this.options.store.claim({ ...identity, token: randomUUID(), now: this.time(), leaseMs: this.lease }));
    const record = claim.record;
    if (record.fingerprint !== identity.fingerprint) throw new IdempotencyError('CONFLICT');
    if (!claim.acquired) {
      if (record.state !== 'COMPLETED') throw new IdempotencyError('BLOCKED');
      await this.emit(record, 'REPLAYED');
      return copyJson(record.result) as R;
    }
    await this.emit(record, 'CLAIMED');
    // An asynchronous audit sink may have outlived this claim. Do not start a stale worker.
    const active = await this.storage(() => this.options.store.get(record.id, this.time()));
    if (!active || active.token !== record.token || active.version !== record.version ||
        active.state !== 'IN_PROGRESS' || this.time() >= record.leaseExpiresAt) throw new IdempotencyError('STALE');
    const remainingLease = record.leaseExpiresAt - this.time();
    if (remainingLease <= 0) throw new IdempotencyError('STALE');
    let timer: ReturnType<typeof setTimeout> | undefined;
    let result: JsonValue;
    try {
      const output = await Promise.race([
        Promise.resolve().then(handler),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Deadline()), Math.min(this.timeout, remainingLease)); }),
      ]);
      try { result = copyJson(output); } catch { throw new InvalidResult(); }
    } catch (error) {
      const confirmed = error instanceof ConfirmedFailure;
      const state = confirmed ? 'FAILED' : 'UNKNOWN';
      // Expiration may already have fenced this worker. Never overwrite a reconciled record.
      const changed = await this.storage(() => this.options.store.compareAndSet(record.id, record.token, record.version, { state, now: this.time() }));
      if (!changed) {
        // Lease expiry or operator reconciliation superseded this attempt. Do not emit a false transition.
        throw new IdempotencyError('STALE');
      }
      await this.emit(record, error instanceof Deadline ? 'TIMEOUT' : error instanceof InvalidResult ? 'INVALID_RESULT' : confirmed ? 'CONFIRMED_FAILURE' : 'UNCERTAIN', state);
      throw new IdempotencyError(confirmed ? 'CONFIRMED_FAILURE' : 'UNKNOWN');
    } finally { if (timer !== undefined) clearTimeout(timer); }
    const saved = await this.storage(() => this.options.store.compareAndSet(record.id, record.token, record.version,
      { state: 'COMPLETED', now: this.time(), ttlMs: this.ttl, result }));
    if (!saved) throw new IdempotencyError('STALE');
    await this.emit(record, 'COMPLETED', 'COMPLETED');
    return copyJson(result) as R;
  }
  async inspect(key: OperationKey): Promise<ExecutionRecord | undefined> {
    const { id } = operationIdentity(key, null, this.options.hashSecret);
    return this.storage(() => this.options.store.get(id, this.time()));
  }
  /** Operator-only. Confirm the old worker is stopped and consult downstream evidence first. */
  async reconcile(key: OperationKey, expected: { token: string; version: number },
    outcome: { state: 'COMPLETED'; result: JsonValue; workerStopped: true } | { state: 'FAILED'; workerStopped: true }): Promise<void> {
    if (outcome.workerStopped !== true) throw new IdempotencyError('INVALID_INPUT');
    const record = await this.inspect(key);
    if (!record || record.state !== 'UNKNOWN' || record.token !== expected.token || record.version !== expected.version) throw new IdempotencyError('STALE');
    const transition: Transition = outcome.state === 'COMPLETED'
      ? { state: 'COMPLETED', result: copyJson(outcome.result), ttlMs: this.ttl, now: this.time() }
      : { state: 'FAILED', now: this.time() };
    if (!await this.storage(() => this.options.store.compareAndSet(record.id, expected.token, expected.version, transition))) throw new IdempotencyError('STALE');
  }
  /** Explicit retry permission only for a confirmed FAILED record. No payload/key changes. */
  async releaseFailed(key: OperationKey, expected: { token: string; version: number }): Promise<void> {
    const { id } = operationIdentity(key, null, this.options.hashSecret);
    if (!await this.storage(() => this.options.store.releaseFailed(id, expected.token, expected.version))) throw new IdempotencyError('STALE');
  }
}

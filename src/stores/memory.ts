import { IdempotencyError } from '../errors.js';
import { copyJson } from '../core/key.js';
import type { ExecutionRecord } from '../types.js';
import type { Claim, ClaimRequest, IdempotencyStore, Transition } from './store.js';

const clone = (r: ExecutionRecord): ExecutionRecord => ({ ...r, ...(r.result !== undefined ? { result: copyJson(r.result) } : {}) });
/** One shared instance, one process. No durability or automatic unresolved-record eviction. */
export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<string, ExecutionRecord>();
  private current(id: string, now: number): ExecutionRecord | undefined {
    const record = this.records.get(id);
    if (record?.state === 'COMPLETED' && record.expiresAt !== undefined && now >= record.expiresAt) {
      this.records.delete(id);
      return undefined;
    }
    if (record?.state === 'IN_PROGRESS' && now >= record.leaseExpiresAt) {
      record.state = 'UNKNOWN'; record.version++; record.updatedAt = now;
    }
    return record;
  }
  async claim(request: ClaimRequest): Promise<Claim> {
    const previous = this.current(request.id, request.now);
    if (previous) return { acquired: false, record: clone(previous) };
    const record: ExecutionRecord = { id: request.id, fingerprint: request.fingerprint, token: request.token,
      version: 1, state: 'IN_PROGRESS', updatedAt: request.now, leaseExpiresAt: request.now + request.leaseMs };
    this.records.set(record.id, record);
    return { acquired: true, record: clone(record) };
  }
  async get(id: string, now: number): Promise<ExecutionRecord | undefined> {
    const record = this.current(id, now);
    return record ? clone(record) : undefined;
  }
  async compareAndSet(id: string, token: string, version: number, transition: Transition): Promise<boolean> {
    const record = this.current(id, transition.now);
    if (!record || record.token !== token || record.version !== version) return false;
    if (record.state !== 'IN_PROGRESS' && record.state !== 'UNKNOWN') return false;
    if (record.state === 'UNKNOWN' && transition.state === 'UNKNOWN') return false;
    const next: ExecutionRecord = { ...record, state: transition.state, version: version + 1, updatedAt: transition.now };
    if (transition.state === 'COMPLETED') {
      if (transition.result === undefined || transition.ttlMs === undefined || !Number.isSafeInteger(transition.ttlMs) || transition.ttlMs <= 0) throw new IdempotencyError('INVALID_INPUT');
      next.result = copyJson(transition.result);
      next.expiresAt = transition.now + transition.ttlMs;
    }
    this.records.set(id, next);
    return true;
  }
  async releaseFailed(id: string, token: string, version: number): Promise<boolean> {
    const record = this.records.get(id);
    if (!record || record.token !== token || record.version !== version || record.state !== 'FAILED') return false;
    this.records.delete(id);
    return true;
  }
}

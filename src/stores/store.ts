import type { ExecutionRecord, JsonValue } from '../types.js';
export interface ClaimRequest { id: string; fingerprint: string; token: string; now: number; leaseMs: number }
export type Claim = { acquired: boolean; record: ExecutionRecord };
export interface Transition {
  state: 'COMPLETED' | 'FAILED' | 'UNKNOWN';
  now: number;
  ttlMs?: number;
  result?: JsonValue;
}
/** All mutations must be atomic and durable within the documented adapter boundary.
 * Implement bounded I/O deadlines: the executor cannot cancel a hung or ambiguously committed store request. */
export interface IdempotencyStore {
  claim(request: ClaimRequest): Promise<Claim>;
  get(id: string, now: number): Promise<ExecutionRecord | undefined>;
  compareAndSet(id: string, token: string, version: number, transition: Transition): Promise<boolean>;
  releaseFailed(id: string, token: string, version: number): Promise<boolean>;
}

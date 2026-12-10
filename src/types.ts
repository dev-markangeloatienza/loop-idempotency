export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type ExecutionState = 'IN_PROGRESS' | 'COMPLETED' | 'FAILED' | 'UNKNOWN';
export interface OperationKey { tenantId: string; operation: string; operationId: string }
export interface ExecutionRecord {
  id: string;
  fingerprint: string;
  token: string;
  version: number;
  state: ExecutionState;
  updatedAt: number;
  leaseExpiresAt: number;
  expiresAt?: number;
  result?: JsonValue;
}
export interface ExecutionEvent {
  id: string;
  state: ExecutionState;
  timestamp: number;
  reason: 'CLAIMED' | 'REPLAYED' | 'COMPLETED' | 'CONFIRMED_FAILURE' | 'UNCERTAIN' | 'TIMEOUT' | 'INVALID_RESULT';
}
export interface ExecutorOptions {
  store: import('./stores/store.js').IdempotencyStore;
  /** Service-owned secret, >=32 UTF-8 bytes. Never use user-supplied or per-request secrets. */
  hashSecret: string;
  ttlMs?: number;
  leaseMs?: number;
  timeoutMs?: number;
  onEvent?: (event: ExecutionEvent) => void | Promise<void>;
  /** Monotonic epoch-millisecond clock; injectable for deterministic tests. */
  now?: () => number;
}

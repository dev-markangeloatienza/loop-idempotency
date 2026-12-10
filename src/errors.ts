export type ErrorCode = 'INVALID_INPUT' | 'CONFLICT' | 'BLOCKED' | 'UNKNOWN' | 'CONFIRMED_FAILURE' | 'STORAGE' | 'AUDIT' | 'STALE';
export class IdempotencyError extends Error {
  readonly retryable = false;
  constructor(readonly code: ErrorCode) {
    super(`Idempotency: ${code}. Inspect the operation record before retrying.`);
    this.name = 'IdempotencyError';
  }
}
/** Throw ONLY when authoritative evidence proves no side effect occurred. */
export class ConfirmedFailure extends Error {
  constructor() { super('Confirmed no side effect'); this.name = 'ConfirmedFailure'; }
}

import { createHmac } from 'node:crypto';
import { IdempotencyError } from '../errors.js';
import type { JsonValue, OperationKey } from '../types.js';

/** Reject lossy JSON encodings rather than giving different payloads the same hash. */
export function canonicalJson(value: unknown): string {
  const seen = new Set<object>();
  const visit = (v: unknown): string => {
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'number' && Number.isFinite(v)) return JSON.stringify(v);
    if (typeof v !== 'object' || v === null || seen.has(v)) throw new IdempotencyError('INVALID_INPUT');
    const proto: unknown = Object.getPrototypeOf(v);
    if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) throw new IdempotencyError('INVALID_INPUT');
    seen.add(v);
    const keys = Reflect.ownKeys(v);
    if (keys.some(k => typeof k !== 'string')) throw new IdempotencyError('INVALID_INPUT');
    const read = (key: string): unknown => {
      const d = Object.getOwnPropertyDescriptor(v, key);
      if (!d || !('value' in d) || !d.enumerable) throw new IdempotencyError('INVALID_INPUT');
      return d.value as unknown;
    };
    let encoded: string;
    if (Array.isArray(v)) {
      if (keys.length !== v.length + 1) throw new IdempotencyError('INVALID_INPUT');
      encoded = '[' + Array.from({ length: v.length }, (_, i) => visit(read(String(i)))).join(',') + ']';
    } else {
      encoded = '{' + (keys as string[]).sort().map(k => JSON.stringify(k) + ':' + visit(read(k))).join(',') + '}';
    }
    seen.delete(v);
    return encoded;
  };
  try { return visit(value); } catch { throw new IdempotencyError('INVALID_INPUT'); }
}
export function copyJson(value: unknown): JsonValue {
  return JSON.parse(canonicalJson(value)) as JsonValue;
}
export function operationIdentity(key: OperationKey, payload: unknown, secret: string): { id: string; fingerprint: string } {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) throw new IdempotencyError('INVALID_INPUT');
  for (const value of [key?.tenantId, key?.operation, key?.operationId]) {
    if (typeof value !== 'string' || !value.trim() || value.length > 1024) throw new IdempotencyError('INVALID_INPUT');
  }
  const hash = (domain: string, value: unknown): string => createHmac('sha256', secret).update(domain).update(canonicalJson(value)).digest('hex');
  return {
    id: hash('loop-idempotency:key:v1:', [key.tenantId, key.operation, key.operationId]),
    fingerprint: hash('loop-idempotency:payload:v1:', payload),
  };
}

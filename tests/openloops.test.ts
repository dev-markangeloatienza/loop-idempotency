import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tool } from 'openloops/tools';
import type { BaseParams } from 'openloops/tools';
import { withIdempotency, InMemoryIdempotencyStore } from '../src/index.js';
import { refundDemo } from '../examples/refund-agent.js';

test('real OpenLoops AgentAction runs two separate actions with one synthetic refund', async () => {
  assert.deepEqual(await refundDemo(), { calls: 1, first: { receiptId: 'synthetic-receipt-1' }, duplicate: { receiptId: 'synthetic-receipt-1' } });
});
test('adapter preserves instance, metadata, validation, original params and subclass this', async () => {
  let received: unknown;
  class CustomTool extends Tool { #label = 'private'; label() { return this.#label; } }
  const original = new CustomTool({ name: 'refund', description: 'refund description', annotations: 'annotation', destructive: true,
    origin: 'mcp', server: 'synthetic', notice: 'untrusted',
    parameters: { type: 'object', properties: { id: { type: 'string', description: 'id' } }, required: ['id'] },
    handler: async (params: unknown) => { received = params; return { data: { ok: true } }; } });
  const wrapped = withIdempotency<{ id: string }>(original, { store: new InMemoryIdempotencyStore(), hashSecret: 'synthetic-test-secret-not-production',
    key: (args, context) => ({ tenantId: context.actor.userId!, operation: 'refund', operationId: args.id }) });
  const context: BaseParams = { actor: { userId: 'tenant', activeRoles: [], activePermissions: new Set<string>(), can: () => false, isAdmin: () => false }, sessionId: 'session', answerId: 'answer' };
  const params = { ...context, id: 'op' };
  assert.ok(wrapped instanceof Tool); assert.equal((wrapped as CustomTool).label(), 'private');
  for (const k of ['name', 'description', 'annotations', 'destructive', 'parameters', 'origin', 'server', 'notice'] as const) assert.equal(wrapped[k], original[k]);
  assert.deepEqual(wrapped.meta, original.meta); assert.deepEqual(wrapped.validate({}), original.validate({}));
  assert.deepEqual(await wrapped.run(params), { data: { ok: true } }); assert.equal(received, params);
  assert.deepEqual(await wrapped.run({ ...params, sessionId: 'new' }), { data: { ok: true } });
  assert.equal(received, params);
});

test('real AgentAction handles UNKNOWN, BLOCKED, confirmed failure and conflict without retry', async () => {
  const { AgentAction } = await import('openloops/tasks');
  const { ConfirmedFailure } = await import('../src/index.js');
  const context: BaseParams = { actor: { userId: 'tenant', activeRoles: [], activePermissions: new Set(), can: () => false, isAdmin: () => false }, sessionId: 's', answerId: '000000000000000000000001' };
  for (const kind of ['unknown', 'confirmed'] as const) {
    let calls = 0;
    const tool = new Tool({ name: 't', description: 'd', parameters: { type: 'object', properties: { id: { type: 'string', description: 'id' } }, required: ['id'] },
      handler: async () => { calls++; throw kind === 'confirmed' ? new ConfirmedFailure() : new Error('sensitive'); } });
    const wrapped = withIdempotency<{ id: string }>(tool, { store: new InMemoryIdempotencyStore(), hashSecret: 'synthetic-test-secret-not-production', key: a => ({ tenantId: 't', operation: 'o', operationId: a.id }) });
    const action = AgentAction.factory({ name: 't' }); await action.runTool(wrapped, { id: '1' }, context);
    assert.equal(action.status, 'failed'); assert.equal(action.canRetry, false); assert.ok(!action.error?.message.includes('sensitive'));
    assert.ok(action.error?.message.includes(kind === 'confirmed' ? 'CONFIRMED_FAILURE' : 'UNKNOWN'));
    const duplicate = AgentAction.factory({ name: 't' }); await duplicate.runTool(wrapped, { id: '1' }, context);
    assert.equal(duplicate.canRetry, false); assert.ok(duplicate.error?.message.includes('BLOCKED'));
    const conflict = AgentAction.factory({ name: 't' }); await conflict.runTool(wrapped, { id: '1', extra: 2 }, context);
    assert.equal(conflict.canRetry, false); assert.ok(conflict.error?.message.includes('CONFLICT'));
    const invalid = AgentAction.factory({ name: 't' }); await invalid.runTool(wrapped, {}, context);
    assert.equal(invalid.canRetry, false); assert.equal(calls, 1);
  }
});
test('adapter recovery preserves data envelope and rejects malformed reconciled output', async () => {
  const { IdempotencyExecutor, IdempotencyError } = await import('../src/index.js');
  const store = new InMemoryIdempotencyStore(); const hashSecret = 'synthetic-test-secret-not-production';
  const executor = new IdempotencyExecutor({ store, hashSecret });
  const key = { tenantId: 't', operation: 'o', operationId: 'i' };
  let calls = 0;
  const tool = new Tool({ name: 't', description: 'd', parameters: { type: 'object', properties: {}, required: [] }, handler: async () => { calls++; throw new Error(); } });
  interface Arguments { id: string }
  const wrapped = withIdempotency<Arguments>(tool, { store, hashSecret, key: () => key });
  const params = { id: 'i', actor: { userId: 't', activeRoles: [], activePermissions: new Set<string>(), can: () => false, isAdmin: () => false }, sessionId: 's', answerId: 'a' };
  await assert.rejects(wrapped.run(params));
  await executor.reconcile(key, (await executor.inspect(key))!, { state: 'COMPLETED', result: { data: { receiptId: 'verified' } }, workerStopped: true });
  assert.deepEqual(await wrapped.run(params), { data: { receiptId: 'verified' } }); assert.equal(calls, 1);
  const badKey = { ...key, operationId: 'bad' };
  const bad = withIdempotency<Arguments>(tool, { store, hashSecret, key: () => badKey });
  await assert.rejects(bad.run(params));
  await executor.reconcile(badKey, (await executor.inspect(badKey))!, { state: 'COMPLETED', result: { receiptId: 'wrong-envelope' }, workerStopped: true });
  await assert.rejects(bad.run(params), e => e instanceof IdempotencyError && e.code === 'INVALID_INPUT');
  assert.equal(calls, 2);
});
test('key callback exceptions are sanitized and direct calls validate arguments', async () => {
  const { IdempotencyError } = await import('../src/index.js'); let calls = 0;
  const tool = new Tool({ name: 't', description: 'd', parameters: { type: 'object', properties: { id: { type: 'string', description: 'id' } }, required: ['id'] }, handler: async () => ({ data: ++calls }) });
  const wrapped = withIdempotency<{ id: string }>(tool, { store: new InMemoryIdempotencyStore(), hashSecret: 'synthetic-test-secret-not-production', key: () => { throw new Error('secret'); } });
  assert.equal(wrapped.constructor, tool.constructor);
  await assert.rejects(wrapped.run({ id: 'i', actor: { activeRoles: [], activePermissions: new Set(), can: () => false, isAdmin: () => false }, sessionId: 's', answerId: 'a' }), e => e instanceof IdempotencyError && e.code === 'INVALID_INPUT' && !e.message.includes('secret'));
  assert.equal(calls, 0);
});

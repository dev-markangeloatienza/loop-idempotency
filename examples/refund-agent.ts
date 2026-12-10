import { Tool } from 'openloops/tools';
import { AgentAction } from 'openloops/tasks';
import { InMemoryIdempotencyStore, withIdempotency } from '../src/index.js';

/** Real OpenLoops tool/action execution; synthetic backend, no model or MongoDB. */
export async function refundDemo(): Promise<{ calls: number; first: unknown; duplicate: unknown }> {
  let calls = 0;
  const tool = new Tool({
    name: 'issue_refund', description: 'Issue a synthetic refund', destructive: true,
    parameters: { type: 'object', properties: {
      refundId: { type: 'string', description: 'Stable business operation ID' },
      amount: { type: 'number', description: 'Amount in cents' },
    }, required: ['refundId', 'amount'], additionalProperties: false },
    handler: async () => ({ data: { receiptId: `synthetic-receipt-${++calls}` } }),
  });
  const wrapped = withIdempotency<{ refundId: string; amount: number }>(tool, {
    store: new InMemoryIdempotencyStore(),
    hashSecret: 'synthetic-demo-secret-do-not-use-in-production',
    key: (args, context) => ({ tenantId: context.actor.userId!, operation: tool.name, operationId: args.refundId }),
  });
  const actor = { userId: '000000000000000000000001', activeRoles: [], activePermissions: new Set<string>(), can: () => false, isAdmin: () => false };
  const args = { refundId: 'synthetic-refund-1', amount: 1000 };
  // AgentAction.runTool is the public execution contract after upstream approval.
  // A real Agent checks destructive tool approval in its pipeline before reaching this call.
  const first = AgentAction.factory({ name: tool.name, approved: true });
  const second = AgentAction.factory({ name: tool.name, approved: true });
  await first.runTool(wrapped, args, { actor, sessionId: 'session-1', answerId: '000000000000000000000002' });
  await second.runTool(wrapped, args, { actor, sessionId: 'session-2', answerId: '000000000000000000000003' });
  if (first.status !== 'completed' || second.status !== 'completed') throw new Error('Synthetic refund demo failed');
  return { calls, first: first.output, duplicate: second.output };
}
if (process.argv[1]?.endsWith('/refund-agent.js')) console.log(JSON.stringify(await refundDemo(), null, 2));

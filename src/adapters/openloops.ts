import type { Tool, BaseParams } from 'openloops/tools';
import { IdempotencyExecutor } from '../core/executor.js';
import type { ExecutorOptions, JsonValue, OperationKey } from '../types.js';
import { IdempotencyError } from '../errors.js';
export interface ProtectedTool<A extends { [K in keyof A]: JsonValue }> extends Tool {
  run(params: A & BaseParams): Promise<{ data: JsonValue }>;
};
export interface ToolOptions<A> extends ExecutorOptions {
  key: (args: A, context: BaseParams) => OperationKey;
}
/** Compatible with OpenLoops' single merged argument/context object and JSON tool outputs. */
export function withIdempotency<A extends { [K in keyof A]: JsonValue }>(tool: Tool, options: ToolOptions<A>): ProtectedTool<A> {
  const executor = new IdempotencyExecutor(options);
  const run = async (params: A & BaseParams): Promise<{ data: JsonValue }> => {
    if (!params || typeof params !== 'object') throw new IdempotencyError('INVALID_INPUT');
    const { actor, sessionId, answerId, ...args } = params;
    if (!actor || typeof sessionId !== 'string' || typeof answerId !== 'string') throw new IdempotencyError('INVALID_INPUT');
    // OpenLoops intentionally exposes an untyped Tool.run; consumers supply A at this boundary.
    let key: OperationKey;
    try {
      if (tool.validate(args).length) throw new IdempotencyError('INVALID_INPUT');
      key = options.key(args as unknown as A, { actor, sessionId, answerId });
    } catch { throw new IdempotencyError('INVALID_INPUT'); }
    const result = await executor.execute(key, args, async () => {
      const output: unknown = await tool.run(params);
      if (!output || typeof output !== 'object' || !('data' in output)) throw new IdempotencyError('INVALID_INPUT');
      return output as { data: JsonValue };
    });
    // Operator reconciliation uses the core executor; verify its envelope on replay as well.
    if (!result || typeof result !== 'object' || !('data' in result)) throw new IdempotencyError('INVALID_INPUT');
    return result;
  };
  return new Proxy(tool, {
    get(target, property) {
      if (property === 'run') return run;
      if (property === 'constructor') return target.constructor;
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as ProtectedTool<A>;
}

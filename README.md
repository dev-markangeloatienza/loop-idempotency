# loop-idempotency

Tenant-scoped execution protection for OpenLoops tools. Repeated agent runs can attempt the same refund or order more than once. This package atomically claims a business operation, replays its completed result, rejects conflicting inputs, and keeps uncertain outcomes blocked for reconciliation.

**MVP:** one-process in-memory storage. No restart-safe or distributed guarantee. No exactly-once guarantee across external services. [On npm](https://www.npmjs.com/package/loop-idempotency). 0.1.0 was a manual bootstrap publish without provenance; 0.1.1 and later are published by the repository's GitHub Actions workflow.

## Install

From npm:

```sh
npm install --ignore-scripts loop-idempotency openloops@0.27.0 nanosaas@0.15.0
```

Requires Node >=22.19.0. Development/release checks use Node 24 LTS. ESM only. OpenLoops is an exact peer dependency; its upstream dependency tree is not bundled here. See [dependency review](docs/dependency-security-review.md).

## Quick start

```ts
import { Tool } from 'openloops/tools';
import { InMemoryIdempotencyStore, withIdempotency } from 'loop-idempotency';

const store = new InMemoryIdempotencyStore(); // share across all runs in this process
const refundTool = new Tool({
  name: 'issue_refund', description: 'Issue a refund', destructive: true,
  parameters: {
    type: 'object',
    properties: {
      refundId: { type: 'string', description: 'Stable business operation ID' },
      amount: { type: 'number', description: 'Amount in cents' },
    },
    required: ['refundId', 'amount'], additionalProperties: false,
  },
  handler: async () => ({ data: { receiptId: 'synthetic-receipt' } }),
});

const protectedTool = withIdempotency<{ refundId: string; amount: number }>(refundTool, {
  store,
  hashSecret: 'synthetic-example-replace-with-a-service-owned-random-secret',
  key: (args, context) => ({
    tenantId: context.actor.userId!, // use your authenticated organization/user boundary
    operation: 'issue_refund:v1',
    operationId: args.refundId,
  }),
  ttlMs: 86_400_000,
});
// Add protectedTool to your configured OpenLoops Agent's tools.
```

Use a stable service-owned random HMAC secret of at least 32 bytes in real deployments. Do not derive it from user input or rotate it without planning for existing operation records: changing the secret changes the namespace. A key must represent the business operation, not an LLM call ID. Authorization must run before every invocation/replay; tenant isolation does not replace permissions.

OpenLoops passes one object containing business arguments plus `actor`, `sessionId`, `answerId`. Those reserved context fields are passed through but excluded from the fingerprint. If other context affects the operation, encode that distinction in your key. The wrapper retains metadata/schema and original tool behavior, including destructive flags; it does not replace the upstream approval pipeline. Callers must not mutate arguments while execution is in flight.

Compatible tools return JSON-only `{data}` values. The replay result is stored in memory: return non-secret receipts, never credentials or sensitive full records. For example, `{data: {note: undefined}}`, Date or database-ID objects are not JSON-compatible. Non-JSON output after execution produces UNKNOWN, because the effect may already have happened. JSON input excludes undefined, sparse arrays, non-finite numbers, bigint, cycles, accessors and class instances.

## Working integration

```sh
npm ci --ignore-scripts
npm run example
```

[The example](examples/refund-agent.ts) executes two real OpenLoops `AgentAction` instances against a synthetic refund Tool, with different sessions and one operation ID. Both receive the same receipt; the refund counter is one. It needs no model/API key, database or payment account. It exercises the tool/action layer after approval, not a full LLM-driven `Agent.run`.

## Interactive guide (no coding needed)

```sh
npm ci --ignore-scripts
npm run ui        # then open http://127.0.0.1:4173
```

A local page with three tabs: a plain-English explanation, a live simulator where you can double-send fake refunds, crash the fake backend and play operator, and every document in this repository rendered in one place. It runs the real executor with synthetic data, binds to loopback only, makes no outbound network calls, and is a developer aid that is not part of the published package. Use `--port <n>` after `--` if 4173 is taken (`npm run ui -- --port 4200`).

## API

| Export | Purpose |
|---|---|
| `withIdempotency<A>(tool, options)` | Typed public Tool wrapper; argument generic supplied because upstream Tool is untyped. |
| `IdempotencyExecutor(options)` | Framework-independent executor. |
| `executor.execute(key, payload, handler)` | Claim, execute once within storage boundary, or replay. Concurrent loser throws BLOCKED. |
| `executor.inspect(key)` | Copy of current record; observes expired leases as UNKNOWN. |
| `executor.reconcile(key, expected, outcome)` | Operator-only UNKNOWN -> COMPLETED/FAILED with token/version and `workerStopped: true`. |
| `executor.releaseFailed(key, expected)` | Operator-only removal of FAILED record to authorize a new attempt. |
| `InMemoryIdempotencyStore` | Atomic in-memory store; share the instance. |
| `ConfirmedFailure` | Explicit assertion that no side effect occurred. Other exceptions mean UNKNOWN. |
| `IdempotencyError` | Sanitized `code`, with `retryable=false` for OpenLoops. |
| `operationIdentity`, `canonicalJson` | Deterministic HMAC identity and strict JSON encoding utilities. |

Options: required `store`, `hashSecret`; optional `ttlMs` (24h), `leaseMs` (60s), `timeoutMs` (80% of lease), `onEvent`, `now`. Durations are positive integer milliseconds <=2,147,483,647; timeout <= lease. The default clock uses performance.timeOrigin + performance.now() to avoid wall-clock adjustments during a process lifetime; custom clocks must be monotonic epoch milliseconds. Timeout does not abort the underlying handler or external service.

Error codes: INVALID_INPUT, CONFLICT, BLOCKED, UNKNOWN, CONFIRMED_FAILURE, STORAGE, AUDIT, STALE. Errors deliberately omit raw arguments/results/exceptions. Audit events contain hashed ID, state, timestamp and reason. Sink failures surface as AUDIT; they never release an operation. An audit failure after completion can hide the first response; subsequent execution replays the stored result. Recovery itself is an operator action; record it in your application's privileged audit trail.

## States and recovery

```mermaid
stateDiagram-v2
    [*] --> IN_PROGRESS: atomic claim
    IN_PROGRESS --> COMPLETED: result committed
    IN_PROGRESS --> FAILED: confirmed no effect
    IN_PROGRESS --> UNKNOWN: error / timeout / expired lease
    UNKNOWN --> COMPLETED: authoritative reconciliation
    UNKNOWN --> FAILED: confirmed no effect and worker stopped
    FAILED --> [*]: explicit release for retry
    COMPLETED --> [*]: result TTL expires
```

No automatic retry, even for FAILED. An expired lease never grants permission to execute again. An unresolved record stays blocked indefinitely. Reconcile only after the original worker can no longer perform the operation and downstream evidence establishes the outcome. A true `workerStopped` argument is an assertion by the operator, not proof established by the library.

```ts
const record = await executor.inspect(key);
if (record?.state === 'UNKNOWN') {
  // First stop/join the old worker and query the downstream service.
  await executor.reconcile(key, record, {
    state: 'COMPLETED', result: { data: { receiptId: 'verified-receipt' } }, workerStopped: true,
  });
}
// If reconciliation proves no effect, use state:'FAILED', then inspect again
// and releaseFailed(key, freshRecord) before retrying.
```

For wrapped tools, create the recovery executor with the same store/secret and reconcile the complete `{data: ...}` envelope. Core-only handlers use their own result shape. Validate the envelope before reconciling: a malformed COMPLETED record is rejected on replay and cannot be corrected by reconcile. Disable the affected operation and resolve the record administratively before its TTL ends, rather than allowing another side effect. Only direct calls to the protected `.run` are guarded; original tool references or subclass methods invoking `this.run` bypass the wrapper.

Compare-and-set tokens/versions fence local writes; they do not cancel remote work. Downstream idempotency keys remain strongly advisable. Expiration intentionally ends completed replay protection; choose TTL longer than your retry horizon. Releasing FAILED similarly ends conflict history for that record.

## Storage contract

`IdempotencyStore` exposes `claim`, `get`, `compareAndSet`, `releaseFailed` (see exported types). Each mutation must be atomic within its boundary. Claims return the existing record or acquire a unique token; writes match token/version and valid states. Adapter storage errors must fail closed, never silently lose records. Persist claims before running side effects; do not evict unresolved entries. Completed records alone expire. Return copies, not mutable live references.

The in-memory adapter is a single Map. Separate processes/instances and restarts are unprotected; there is no distributed adapter. Lazy cleanup removes completed records only when accessed, so unused records and unresolved records consume memory. Bound workload/lifetime at the host; do not use eviction to silently permit retries.

## Development

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
npm run verify:package
# or npm run check
```

Node's built-in test runner avoids another testing dependency. Test/demo runtime uses Node permission mode, reads only this repository; synthetic tests make no network calls (Node permission mode does not block network access). `skipLibCheck` avoids rechecking upstream declaration implementation details; our code, public usage and packed consumer compile in strict mode. The library introduces no `any`.

[Interactive guide](#interactive-guide-no-coding-needed) · [Specifications](specs/requirements.md) · [framework analysis](docs/openloops-analysis.md) · [architecture](docs/architecture.md) · [security](SECURITY.md) · [release guide](docs/publishing.md).

MIT licensed. Source: [dev-markangeloatienza/loop-idempotency](https://github.com/dev-markangeloatienza/loop-idempotency). 0.1.0 has no provenance attestation. 0.1.1 has one, linking the published tarball to this repository's tag `v0.1.1` and commit `a6834ef`. Check the npm page of the version you install for its provenance details.

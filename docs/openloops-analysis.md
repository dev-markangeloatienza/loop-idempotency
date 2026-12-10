# OpenLoops analysis
Reviewed 2026-12-09: npm **0.27.0**, registry gitHead `b13f0ffd9d812fd3765268a7ff52c1103e01cba6`. Public source downloaded at that revision, published tarball inspected before installation. All paths below are relative to that [revision](https://github.com/jbarcosdev/openloops/tree/b13f0ffd9d812fd3765268a7ff52c1103e01cba6). Installed declarations verified by compilation and real-package tests.

| Area | Verified behavior and source |
|---|---|
| Agent lifecycle | `src/harness/agent.ts`: construct with explicit loop, create/load actor-scoped chat, guards, task execution, persist resulting chat; `run` returns data/error. Instance per concurrent run. |
| Loop | `src/harness/agent-loop.ts`, `src/loops/agi-loop.ts`: named nodes, initialNode and run context/harness; `runLoop` respects iteration limits and stored task.nextNode. |
| Tools | `src/tools/tool.ts`: public `Tool` class with schema, metadata, destructive flag, origin/server/notice, private handler; `run(...args)` delegates to handler returning `{data}`. Tool itself is not generic. |
| Execution | `src/services/tasks/entities/agent-action.entity.ts`: public `AgentAction.runTool` validates args and calls `tool.run({...args,...baseParams})`, unwraps data, records errors and `retryable`. BaseParams contains actor, sessionId, answerId. |
| Guardrails | `src/harness/tool-pipeline.ts`: name/schema/reference/identifier checks, destructive approval, MCP trust gates before action execution. `docs/guardrails.md` documents input guards. |
| Approvals | Agent requestApproval persists continuation; destructive tools and unapproved MCP servers are gated by pipeline. Calling Tool.run or AgentAction directly is NOT an authorization/approval boundary. |
| Retries/resume | Agent uses persisted tasks/nextNode. AgentAction.canRetry checks failed and retryable !== false. MCP timeouts are marked nonretryable. Our public errors set retryable=false. |
| Persistence | `src/services/*/repositories`, `src/db`: MongoDB-backed chat/task/action and workspace records through nanosaas; full Agent.run needs DB. |
| Actor/tenant | `BaseParams.actor` uses nanosaas ActorLike. Auth and tenant ownership are host responsibilities; scope is derived from authenticated actor. No inferred tenantId property. |
| Existing dedup | ToolPipeline checks task.findExecuted for identical completed/failed calls; completed duplicate is blocked, not replayed. `receive-automation-event.use-case.ts` plus `src/db/indexes/automation-runs.ts` deduplicates automationId/idempotencyKey events with a unique index. |
| Public exports | `openloops/tools` exports Tool/BaseParams; `openloops/tasks` exports AgentAction. No internal deep imports used. |
| Testing | Upstream Jest/ts-jest tests include tool pipeline and agent-action fixtures; our Node test runner exercises public Tool and AgentAction with synthetic ActorLike, no DB/model. |
| Dependencies | Node >=22 upstream; peer nanosaas ^0.15.0. Resolved pi-ai 1.8.0 requires >=22.19.0; our floor follows it. |

## Complementary scope
Protect a business operation across different actions, sessions and agent runs sharing a store. Replay successful outcomes, reject conflicting payloads, atomically claim ownership, and retain uncertainty until reconciliation. This adds guarantees beyond task-local loop suppression; it does not replace upstream guardrails or automation event deduplication.

## Integration decision
Wrap the original Tool with a Proxy replacing only public run; bind other methods to the original instance. Metadata, validation, class identity and custom method receiver are retained. Public types derive from Tool and BaseParams. A type-only dependency means importing this package does not initialize OpenLoops' provider stack. OpenLoops is an exact peer + dev dependency, not a bundled runtime copy.

Compatible tools accept the merged single object and return JSON values in `{data}`. Non-JSON results cannot be replayed safely and become UNKNOWN if discovered after execution. Consumers supply the argument generic because upstream Tool is untyped. Reserved actor/sessionId/answerId fields are context, not business args. Authorization must happen before replay. Subclass methods remain bound; the typed wrapper promises the base Tool surface, not arbitrary subclass members.

Full LLM Agent.run is intentionally not claimed: it needs MongoDB, persistence configuration and a model. `examples/refund-agent.ts` uses the actual public action execution path after approval, demonstrating distinct actions/sessions returning one refund receipt. Upstream logging may include raw args independently of this wrapper's redacted events; configure host logging accordingly.

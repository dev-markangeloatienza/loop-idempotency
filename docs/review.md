# Independent review and coordinator decisions

Claude Code was invoked with `claude -p`, all built-in tools disabled, empty MCP configuration, no settings sources and no session persistence. A project-only bundle was supplied on stdin; Claude did not edit files or execute tests. Native CLI authentication was used without inspecting or copying credential files. Raw output remains in ignored `.audit/claude-review.txt`.

The first review was against the initial 20-test revision. Coordinator evaluated each finding rather than accepting it automatically:

| Finding | Disposition |
|---|---|
| H1 stale claim can execute after slow audit | Fixed: ownership/state/version/lease recheck before handler, remaining-lease timeout, default timeout 80% of lease. Regression test. Worker quiescence remains a necessary host invariant. |
| H2 wrong reconciliation envelope corrupts replay | Fixed: validate wrapper replay envelope, document full `{data}` recovery shape, test valid and malformed operator reconciliation. |
| H3 TypeScript 6 consumer invocation | Reproduced TS5112; fixed with --ignoreConfig. Actual packed-consumer checks pass. |
| H4 Node 22 runner flag | Confirmed using 22.19.0 --help; switched to experimental alias accepted by both supported Node lines. Actual Node22 check passes. |
| M1 failed CAS reported confirmed failure | Fixed: stale terminal write throws STALE and does not emit false state transition. Regression test. |
| M2 non-JSON outputs become UNKNOWN | Intentional fail-safe boundary; prominent examples and distinct INVALID_RESULT audit reason added. No unsafe conversion of Date/database IDs. |
| M3 proxy bypass / constructor | Preserve constructor identity; document that only direct protected run is guarded. Actual upstream public Tool has no alternate instance dispatch path. Custom subclasses/original references remain host responsibility. |
| M4 real framework error contract untested | Added actual AgentAction error, blocked duplicate, conflict and validation tests; all non-retryable. Tool.run directly propagates exceptions. |
| Interface generic | Mapped constraint now accepts interfaces as well as type aliases. |
| Key callback exceptions | Sanitized to INVALID_INPUT with retryable=false. |
| Hung store I/O | Adapter contract requires bounded I/O deadlines; no pretending executor cancellation reverses an ambiguous store write. |
| Date.now clock jumps | Default changed to performance.timeOrigin + performance.now(). |
| Network isolation claim | Corrected: Node permission model restricts filesystem/child capabilities, not network. Synthetic tests invoke no network paths. |
| Stale artifacts | Build/test outputs cleaned; each packed consumer uses a fresh directory. Audit evidence retained. |
| Workflow hardening | Official action v4 tags resolved to immutable commits. OIDC permission is scoped to the publish job; no token secrets. Separate build/publish jobs deferred for this small package. |
| Bootstrap/repository/task checklist | Explicit manual release guide; real repository URL required by guard; tasks updated only on verified completion. |

All 26 tests pass on Node 22.19.0 and 24.23.0; typecheck, build and package verification pass on both. Claude's follow-up verdict: “I found no remaining high or medium bugs in the supplied code.” This was static review, not independent test execution. Remaining low-severity release/docs feedback was addressed: provenance is a workflow flag rather than forced on interactive bootstrap; bootstrap needs a distinct version; malformed reconciled envelope warnings added; typo fixed. Missing-data first execution still reports UNCERTAIN (safe UNKNOWN); this minor diagnostic distinction is accepted. Claude did not audit upstream dependencies or source internals; the coordinator performed that bounded review.

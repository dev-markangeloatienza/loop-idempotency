# Requirements
MVP scope: one-process operation-level protection, complementary to OpenLoops task/event deduplication.

| ID | Requirement |
|---|---|
| FR-001 | Wrap public OpenLoops Tool.run; preserve metadata, schema, this binding and BaseParams. Compatible calls have one merged argument/context object and JSON results. |
| FR-002 | Caller selects trusted tenant, operation and business operation ID. HMAC-SHA-256 keys and canonical payload fingerprints; never store raw keys/args. |
| FR-003 | Replay completed JSON results; reject same-key/different-payload requests before running. |
| FR-004 | Atomic claim and fenced compare-and-set transitions. Concurrent losers receive an explicit blocked error. |
| FR-005 | IN_PROGRESS, COMPLETED, FAILED, UNKNOWN; arbitrary errors/timeouts become UNKNOWN. Only explicit ConfirmedFailure means no side effect. |
| FR-006 | Async adapter interface; in-memory implementation atomic within one shared instance/process. |
| FR-007 | Lazy expiration of COMPLETED only. Leases block retries and move expired IN_PROGRESS to UNKNOWN. |
| FR-008 | No automatic failure retry; operator reconciles UNKNOWN then explicitly releases FAILED for retry using version checks. |
| FR-009 | Optional structured awaited audit callback, hashed ID/state/time/reason only. Callback failures surface without releasing claims. |
| FR-010 | Deterministic synthetic refund using real public OpenLoops Tool and action lifecycle, no LLM or database. |
| DOC-001 | Local learning UI (`npm run ui`): plain-English guide, interactive simulator driven by the real executor with synthetic data, and the repository docs rendered in one page. Developer tool only: not in the published package, bound to loopback, no telemetry, no new dependencies. |
| NFR-001 | Strict TS, no new runtime dependencies, Node >=22.19, exact reviewed OpenLoops peer version. |
| NFR-002 | No network/filesystem/credential access by library; tests synthetic, scripts disabled for installation. |
| NFR-003 | ESM build, declarations, packed consumer verification, CI and OIDC publishing preparation. |

Optional/non-MVP: distributed adapter, renewal/heartbeats, automatic retries, full database-backed Agent.run and live model tests. No exactly-once claim across systems.

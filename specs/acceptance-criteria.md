# Acceptance criteria
| Requirement | Observable evidence |
|---|---|
| FR-001 | Real Tool accepts wrapped instance; metadata/schema and BaseParams preserved; upstream AgentAction runs wrapper. |
| FR-002 | Invalid/ambiguous JSON rejected; stable order-independent hashes; no raw key strings in records/events. |
| FR-003 | First/duplicate calls return equal independent results; counter stays one; changed amount rejected. |
| FR-004 | Barrier-driven simultaneous calls: one handler; CAS with stale version fails. |
| FR-005 | Arbitrary thrown error and timeout block; late result never overwrites; confirmed failure is distinct. |
| FR-006 | Store failures before/after side effects fail safely; copies cannot mutate records. |
| FR-007 | Completed TTL permits fresh execution; expired lease and UNKNOWN/FAILED remain blocked. |
| FR-008 | Expected-version reconciliation required; retry only after explicit failed release. |
| FR-009 | Events contain only allowlisted fields; audit failure surfaces and never permits duplication. |
| FR-010 | Synthetic real-package refund replay produces one refund; no external infrastructure. |
| DOC-001 | UI tests (real HTTP, loopback): replay keeps refund count at one; conflict, blocked, tenant isolation, unknown, confirmed-failure and operator recovery behave as documented; foreign Host/Origin and path traversal rejected; packed package contains no UI files. |
| NFR-001..003 | Typecheck, tests, build, packed consumer import + declarations, npm audit/signature results recorded. |

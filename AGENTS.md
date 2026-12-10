# LoopIdempotency

Small TypeScript npm package adding business-operation idempotency to public OpenLoops tools. PROJECT.md is the brief; specs/ is the implementation source of truth. Keep changes focused on the MVP.

Architecture: src/core executor/HMAC canonical JSON; src/stores atomic interface and one-process memory; src/adapters public Tool wrapper; tests and synthetic example. Read docs/openloops-analysis.md and node_modules/openloops/docs/integration-guide.md before changing integration. Use only public exports.

Commands (Node 24 LTS recommended): npm ci --ignore-scripts; npm run typecheck; npm test; npm run build; npm run verify:package; npm run example; npm run check. Run npm audit and npm audit signatures when updating dependencies. Use exact direct versions and commit lockfile.

Strict TypeScript, no unjustified any or suppressed errors. Update requirements/design/acceptance criteria before behavior changes and tasks checklist after verification. Tests must cover concurrency, uncertainty, tenant isolation, conflicts, stale versions, privacy and real package contracts.

Security: no credentials outside this project; no SSH/browser/global/cloud credentials or unrelated env files. No remote shell scripts or dependency lifecycle scripts without separately reviewed approval. Synthetic data only; no model/payment calls in tests. Library has no network or telemetry. Never log raw arguments/secrets. Replay results must be non-secret. Tests use Node permission mode.

FAILED means proven no external effect; ordinary errors/timeouts mean UNKNOWN. Expired leases never authorize reexecution. Operator reconciliation requires old-worker quiescence and downstream evidence; preserve token/version fencing. Do not claim exactly-once or restart safety for memory.

Definition of done: requirements tested, strict typecheck/build/packed-consumer pass, security results documented, review findings resolved or explicitly deferred. Never mark untested work complete. Public GitHub creation/push and npm publication require explicit owner approval. Do not invent public links or provenance badges.

Postman CLI is installed and may be used for API engineering if needed; this MVP does not require live APIs.

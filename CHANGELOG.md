# Changelog

## 0.1.0 — 2026-12-10 (first publish: interactive bootstrap, no provenance attestation)
- Public OpenLoops Tool adapter with business-operation replay and payload conflicts.
- Atomic in-memory claims, conservative states, leases and explicit reconciliation.
- Redacted audit events, HMAC identities and strict JSON result copies.
- Synthetic real-package integration, tests, security review and OIDC release preparation.
- Repository metadata (`repository`, `homepage`, `bugs`) set to the owner-supplied GitHub repository `dev-markangeloatienza/loop-idempotency`, which the release guard requires. `main` is pushed and CI passed. 0.1.0 was published to npm interactively from the owner's account as the first-package bootstrap, so it carries no provenance badge. The next version is intended to be published by the GitHub Actions OIDC workflow with provenance.
- Local learning UI (`npm run ui`): plain-English guide, live simulator on the real executor, rendered repository docs. Developer aid, not packaged.

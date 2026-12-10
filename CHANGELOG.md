# Changelog

## 0.1.2 — 2026-12-11
- Removed the local learning UI and its tests; trimmed docs and specs to the package itself. No library code or API changes. Published by the OIDC workflow; SLSA provenance verified via the registry attestations API (tag `v0.1.2`, commit `6efea1b`, GitHub-hosted builder), tarball shasum `ef215a68…` matching the CI build.

## 0.1.1 — 2026-12-11
- Release-process only; no code or API changes from 0.1.0. First version published by the GitHub Actions OIDC trusted-publisher workflow, which attached npm provenance. Verified through the registry attestations API: SLSA provenance v1, built by GitHub-hosted Actions from `refs/tags/v0.1.1` at commit `a6834ef`, subject matching the published tarball.
- README and docs now describe the published state and repository links.

## 0.1.0 — 2026-12-10 (first publish: interactive bootstrap, no provenance attestation)
- Public OpenLoops Tool adapter with business-operation replay and payload conflicts.
- Atomic in-memory claims, conservative states, leases and explicit reconciliation.
- Redacted audit events, HMAC identities and strict JSON result copies.
- Synthetic real-package integration, tests, security review and OIDC release preparation.
- Repository metadata (`repository`, `homepage`, `bugs`) set to the owner-supplied GitHub repository `dev-markangeloatienza/loop-idempotency`, which the release guard requires. `main` is pushed and CI passed. 0.1.0 was published to npm interactively from the owner's account as the first-package bootstrap, so it carries no provenance badge. The next version is intended to be published by the GitHub Actions OIDC workflow with provenance.
- Local learning UI (`npm run ui`): plain-English guide, live simulator on the real executor, rendered repository docs. Developer aid, not packaged.

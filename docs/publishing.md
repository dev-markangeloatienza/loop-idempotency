# Publishing (manual approval required)

**Status:** `loop-idempotency@0.1.0` was published interactively from the owner's account on 2026-12-10 (bootstrap, no provenance). `loop-idempotency@0.1.1` and `0.1.2` were published by the GitHub Actions OIDC workflow (`latest` is 0.1.2). Verified via the npm registry attestations API: SLSA provenance v1, GitHub-hosted builder, source `dev-markangeloatienza/loop-idempotency`; 0.1.1 at `refs/tags/v0.1.1` / commit `a6834ef`, 0.1.2 at `refs/tags/v0.1.2` / commit `6efea1b`. The npm page badge itself has not been viewed by the assistant. The local `v0.1.0` tag was never pushed because npm cannot republish a version.

First-release problems found and fixed (check these first if a release fails):
- **Environment deployment rule:** "Tag ... is not allowed to deploy to npm-release". The `v*` rule had been saved as a *branch* rule ("applies to 0 branches"). Re-create it with ref type **Tag**.
- **`403 ... OIDC permission denied for this action`:** the npm trusted publisher had only the **npm stage publish** permission. The workflow publishes directly, so the entry needs direct-publish permission.
- **Deployment tag rule must be a wildcard:** a rule for the exact tag `v0.1.1` rejected `v0.1.2`. Use the pattern `v*`, type Tag.
- The registry can take a minute or more after a successful publish to list the version and serve its attestation; poll before concluding it failed.
- A failed attempt can still write a signed provenance statement to the public Sigstore log even though nothing is published. Only the registry attestation for a published version counts.

Next release: bump package.json, lockfile and CHANGELOG, run the checks, tag `v<version>` and push the tag, then approve the `npm-release` deployment.

1. Obtain explicit owner approval for public GitHub creation/push and npm publication. Choose the real repository and available package name; update package metadata, docs and package-verification assertions if renamed.
2. Done: package.json `repository`, `homepage` and `bugs` point at `dev-markangeloatienza/loop-idempotency`. The release guard intentionally fails if the URL does not match the GitHub repository running the workflow, so update it if you use a different owner or repo. Review the public file set before pushing.
3. Follow npm's current first-package setup. Trusted-publisher configuration normally starts in an existing package's Settings. If npm requires an initial bootstrap publish to create it, perform a separately approved interactive publish with the owner's account/2FA; do not add a long-lived token to this repository. Provenance is explicitly enabled by the GitHub workflow, not forced in publishConfig, so a separately approved interactive bootstrap can omit provenance. That bootstrap version will not have a provenance badge. Choose a distinct bootstrap version, then bump package.json and the lockfile for the workflow release: npm never allows republishing the same version. Re-check current npm UI before bootstrap.
4. In npm package Settings, configure GitHub Actions trusted publisher: owner, repo, workflow filename **publish.yml**, environment **npm-release**. Enable direct publishing if the current UI separates it from staged publishing. Match names exactly.
5. In GitHub, create environment **npm-release** with required reviewer protection. Workflow uses a GitHub-hosted runner, Node 24, npm >=11.5.1, `contents:read` and `id-token:write`; no npm token secret.
6. Commit reviewed source and lockfile after approval. Run `npm run check`, audit and signatures. Tag exactly `v<package.json version>` only after release approval and push that approved tag. Workflow validates tag/repository, tests, builds, inspects and publishes the inspected tarball with `--provenance`.
7. Confirm public npm package page shows provenance linked to the correct public GitHub commit/workflow. Supply actual GitHub/npm URLs in the assessment after verification. Never claim the badge based only on workflow YAML.

CI uses read-only permissions. Publish is tag-triggered with environment approval; configure that environment before pushing a tag. A local test does not prove GitHub OIDC is configured. Keep Node 24 and action versions maintained; re-run audit on dependency updates.

Verified against [official npm trusted publishing documentation](https://docs.npmjs.com/trusted-publishers/) on 2026-12-09: OIDC avoids long-lived tokens, requires npm >=11.5.1 and Node >=22.14, and supports GitHub-hosted runners. Public repository/package provenance constraints also apply; see [provenance docs](https://docs.npmjs.com/generating-provenance-statements).

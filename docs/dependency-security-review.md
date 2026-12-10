# Dependency security review
Date: 2026-12-09. Bounded static/dependency review, not a security certification.

## Method and identity
Before installation: retrieved public npm metadata, OpenLoops published tarball and source archive at registry gitHead; inspected exports, scripts and call paths. Verified tarball SHA-512 integrity for OpenLoops, nanosaas, pi-ai and MCP SDK. Resolved lockfile without scripts; queried advisories before executing framework code. Installed with `--ignore-scripts`, empty user/global npm configs, clean process environment and project-local npm cache. No credential files were inspected. No remote shell scripts were executed.

OpenLoops 0.27.0 gitHead: `b13f0ffd9d812fd3765268a7ff52c1103e01cba6`.
Integrity: `sha512-WiX5uRq2nB1uZWdjIeVOUjM4fyn8z0uiZd3wpdqgZm8D3sCUCnu1M600c+/ag1+8mMYY4K64B58cbgw0N3KOzQ==`.
Published `dist/tools/tool.d.ts` matches the inspected source contract. Registry mapping is supported by verified provenance/signatures, but we did not reproduce upstream's build byte-for-byte.

## Reviewed dependency surface
| Package | Locked version | Observations |
|---|---|---|
| openloops | 0.27.0 | No install lifecycle script. prepublishOnly builds upstream, never run. Model, MCP, Slack/search/fetch tools and MongoDB are opt-in call paths. Tool barrel loads built-in modules; integration tests run with Node filesystem restrictions. |
| nanosaas | 0.15.0 | Peer, no install script. Auth/JWT/bcrypt, MongoDB, pino, billing/http helpers. Network through explicit calls; framework logs can expose tool arguments. No credential discovery exercised. |
| @earendil-works/pi-ai | 1.8.0 | Range ^1.7.0 resolves here. Provider SDKs, AWS credential providers, OAuth/credential stores and environment API-key lookup. `dist/env-api-keys.js` can inspect default gcloud credential path when provider discovery is called. Do not invoke those paths in tests. |
| @earendil-works/pi-telemetry | 1.8.0 | Reviewed public dist: typed telemetry adapters, noop and in-memory contexts. No mandatory remote collector found in this surface; this does not attest arbitrary consumer-supplied exporters. |
| @modelcontextprotocol/sdk | 1.32.2 | HTTP/OAuth/SSE transports and stdio client can spawn configured processes and forward selected environment values. No MCP connection used by this package/demo. |
| croner | 11.1.0 | Scheduling dependency of OpenLoops; no install script. Not used by wrapper. |
| protobufjs | 7.6.6 | Only locked package flagged with install script. Static review of scripts/postinstall.js: reads parent package manifest and warns about version scheme. Script still disabled. |

The lockfile resolves 221 dependency entries (220 installed on this platform). Broader transitives include OpenAI/Anthropic/Google/AWS SDKs, HTTP transports, OAuth/validation, MongoDB, pino and protobufjs. Direct versions are exact; all transitives are integrity-locked. This was not a line-by-line audit of 220 packages. `node-domexception@1.0.0` is deprecated; upstream transitive, no known advisory reported.

## Verification results
- `npm audit --json`: **0** known vulnerabilities across all severities at review time.
- `npm audit signatures`: **220** verified registry signatures; **54** verified attestations.
- OpenLoops, nanosaas, pi-ai, MCP metadata advertise SLSA v1 provenance. Evidence locally in ignored `.audit/` and lockfile; signature verification completed successfully.
- No credible malicious behavior or critical unresolved advisory found in reviewed scope. Known high-capability credential/network features are documented, not treated as harmless merely because signed.
- Node 24.23.0 local binary SHA-256 checked against nodejs.org HTTPS SHASUMS256.txt; checksum is integrity verification, not independent release-signature verification.

## Boundaries
The library has no network/filesystem access or telemetry, only Node crypto. Its OpenLoops import is type-only. Tests run with Node permission mode, filesystem reads limited to this repository; Node permission mode does not restrict network access; no model, MCP server, MongoDB or real external service is called. Installed package scripts were not enabled. Keep `.audit`, caches, environment files, tests and fixtures out of the npm artifact. User-facing application logs and downstream effects remain the host's responsibility.

Sources: [npm registry OpenLoops](https://registry.npmjs.org/openloops/0.27.0), [source revision](https://github.com/jbarcosdev/openloops/tree/b13f0ffd9d812fd3765268a7ff52c1103e01cba6), [npm signatures](https://docs.npmjs.com/about-registry-signatures), [npm provenance](https://docs.npmjs.com/generating-provenance-statements).

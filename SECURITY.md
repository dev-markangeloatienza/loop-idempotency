# Security

This package is an MVP, not an exactly-once external transaction system. Read the documented in-memory/restart, TTL and reconciliation boundaries before use.

- Authenticate and authorize before replay. Derive tenant identity from trusted context.
- Keep the HMAC secret stable, random and service-owned; never log it.
- Arguments, raw keys and exceptions are not persisted. JSON replay results are persisted in memory: return only non-secret receipt data.
- Keep UNKNOWN blocked until authoritative downstream reconciliation AND worker quiescence. Never infer no side effect from a timeout.
- Library code makes no network calls or filesystem accesses. Framework/provider dependencies have broader capabilities; review updates before use.
- No lifecycle scripts are needed to build/test this project. Install with scripts disabled.
- Do not expose reconciliation/store mutation to untrusted agents or tenants.

For a suspected vulnerability, contact the maintainer privately through the eventual repository's security reporting mechanism. Until a public repository exists, report privately to the project owner; do not put credentials or exploitable production details in public issues.

# Project: LoopIdempotency — OpenLoops Execution Protection

## Your role

Act as a Senior TypeScript Engineer, Agentic AI Engineer, Software Architect, Security Engineer, and open-source package maintainer.

You are responsible for designing, implementing, testing, and preparing a small, production-conscious npm package that integrates with OpenLoops.

Work using spec-driven development. Do not immediately jump into implementation without understanding the framework and establishing the specifications.

## Project context

This project is a technical assessment for a TypeScript Developer, AI Agents position at Endeavour AI.

The assessment requirements are:

1. Review the OpenLoops public repository.
2. Build an original npm package that implements and uses OpenLoops.
3. Publish the package to npm through GitHub Actions with the Provenance badge.
4. Provide public GitHub and npm repository links.

Reference resources:

- GitHub: https://github.com/jbarcosdev/openloops
- npm: https://www.npmjs.com/package/openloops

The assessment explicitly favors a small, well-made package over a large, overengineered application.

## Project objective

Build a lightweight TypeScript package provisionally named `loop-idempotency`.

The package should extend OpenLoops with reusable idempotency and execution protection for agent-driven tools that perform external side effects.

AI agents can retry, resume, repeat, or concurrently execute operations. Without appropriate safeguards, this may lead to duplicate refunds, orders, payments, notifications, database mutations, or external API operations.

The package should address this problem through deterministic execution controls, rather than relying solely on instructions given to an LLM.

## Phase 0 — Security and dependency verification

Before installing or executing OpenLoops:

- Inspect its public repository and npm registry metadata.
- Identify the exact published version and corresponding source revision where possible.
- Inspect the published npm tarball without executing lifecycle scripts.
- Review direct and transitive dependencies.
- Examine installation scripts, outbound network requests, credential handling, filesystem access, telemetry, and suspicious code.
- Pay particular attention to `nanosaas`, `@earendil-works/pi-ai`, and `@modelcontextprotocol/sdk`.
- Check available npm signatures, provenance attestations, and vulnerability advisories.
- Record findings in `docs/dependency-security-review.md`.

Do not access, read, copy, transmit, or modify credentials outside this project's directory.

Do not access SSH keys, browser sessions, global Git credentials, cloud credentials, Claude credentials, Codex credentials, Shopify credentials, or unrelated environment files.

Do not execute unknown remote shell scripts.

Do not install dependencies with lifecycle scripts enabled unless a specific requirement has been identified, reviewed, and approved.

Use exact dependency versions and commit the lockfile.

Use synthetic data and mock services for development and testing.

If a credible malicious behavior or critical unresolved security issue is discovered, stop the affected operation and report the evidence. Do not silently bypass it.

## Phase 1 — Understand OpenLoops

Review the official source code, documentation, examples, exported types, and published package.

Identify and document:

- Agent lifecycle.
- Agent execution loops.
- Tool definitions and handlers.
- Tool execution lifecycle.
- Guardrails.
- Human approval mechanisms.
- Retry and resume behavior.
- Persistence mechanisms.
- Tenant and actor context.
- Existing idempotency or deduplication mechanisms.
- Public extension points.
- Testing patterns.
- Required peer dependencies.

Determine the most appropriate public integration point for an idempotency wrapper.

Do not invent OpenLoops APIs or rely on undocumented internal imports.

Verify every proposed integration against the actual installed package's public exports and TypeScript definitions.

If OpenLoops already provides equivalent tool-level idempotency protection, document the overlap and identify a small complementary feature rather than duplicating existing functionality.

Create `docs/openloops-analysis.md` with findings and source references.

## Phase 2 — Spec-driven development

Before implementing the package, create the following files:

```text
specs/
├── constitution.md
├── requirements.md
├── design.md
├── acceptance-criteria.md
└── tasks.md
```

### Constitution

Define the engineering principles:

- Security by default.
- Small and focused public API.
- Strict TypeScript.
- Deterministic execution control.
- Explicit failure handling.
- No silent failures.
- No unnecessary dependencies.
- No hidden network requests or telemetry.
- No secret persistence.
- Tenant-aware execution isolation.
- Backward-compatible public interfaces where practical.
- Tests before declaring features complete.

### Requirements

Define functional and non-functional requirements using unique requirement IDs.

Each functional requirement must have corresponding acceptance criteria.

Clearly distinguish MVP requirements from optional enhancements.

### Design

Document:

- Package architecture.
- Integration with OpenLoops.
- Public API.
- Execution lifecycle.
- State transitions.
- Storage abstraction.
- Concurrency guarantees.
- Failure modes.
- Security boundaries.
- Architectural decisions and trade-offs.

### Tasks

Break implementation into small, independently verifiable tasks.

Maintain the task checklist as work progresses.

Do not mark incomplete or untested features as complete.

## Phase 3 — MVP implementation

Implement the smallest useful version of the package.

### Functional requirements

**FR-001: OpenLoops integration**

Provide a typed wrapper or adapter for compatible OpenLoops tools using its verified public API.

The wrapped tool must retain its expected behavior, metadata, parameter schema, execution context, and return contract.

**FR-002: Deterministic idempotency keys**

Allow consumers to define how operation identifiers are generated from tool arguments and relevant execution context.

Keys must support tenant and operation isolation.

Do not expose sensitive argument values in stored keys or logs.

Use a deterministic hashing mechanism where appropriate.

**FR-003: Duplicate execution protection**

When an operation with the same valid idempotency key has already completed, return its stored result without executing the underlying handler again.

Detect conflicting payloads that reuse an existing key.

**FR-004: Concurrent execution protection**

Prevent multiple simultaneous executions of the same operation within the guarantees of the configured storage adapter.

Use an atomic acquisition or claim mechanism.

Do not implement unsafe check-then-write concurrency control.

**FR-005: Execution state management**

Support explicit execution states:

- IN_PROGRESS
- COMPLETED
- FAILED
- UNKNOWN

Define valid state transitions.

A timeout or interrupted execution must not automatically be treated as a confirmed failure when an external side effect may already have occurred.

**FR-006: Storage abstraction**

Provide a storage interface that supports atomic acquisition, state transitions, and result retrieval.

Implement an in-memory adapter for the MVP.

Clearly document that the in-memory adapter is limited to one process and does not provide distributed or restart-safe guarantees.

A distributed storage adapter is optional and must not delay the MVP.

**FR-007: Expiration**

Support configurable expiration for completed operation records.

Do not automatically permit re-execution of unresolved operations simply because a lease or TTL has expired.

**FR-008: Explicit recovery**

Provide a documented strategy for confirmed failures, unknown outcomes, expired execution leases, and reconciliation.

Never claim exactly-once execution across external services unless the downstream system provides the necessary guarantees.

**FR-009: Audit events**

Expose optional structured execution events.

Events may include operation identifiers, execution state, timestamps, and reason codes.

Do not include raw credentials, authorization headers, complete tool arguments, or sensitive tool results by default.

**FR-010: Demonstration**

Include a working OpenLoops integration example that demonstrates duplicate side-effect prevention using a synthetic e-commerce refund operation.

The example must not require real payment processing, Shopify credentials, or production services.

Where possible, provide deterministic tests using a mock model or a documented OpenLoops test mechanism.

## Proposed public API

The following is conceptual. Adapt it to the verified OpenLoops public API.

```typescript
import {
  withIdempotency,
  InMemoryIdempotencyStore
} from "loop-idempotency";

const store = new InMemoryIdempotencyStore();

const protectedTool = withIdempotency(refundTool, {
  store,
  key: (args, context) => ({
    tenantId: context.tenantId,
    operation: "issue_refund",
    operationId: args.refundId
  }),
  ttlMs: 86_400_000
});
```

Do not force this API if OpenLoops requires a different integration pattern.

Keep the final developer experience intuitive and strongly typed.

## Phase 4 — Architecture

Use a simple architecture similar to:

```text
loop-idempotency/
├── .github/
│   └── workflows/
│       ├── ci.yml
│       └── publish.yml
├── specs/
│   ├── constitution.md
│   ├── requirements.md
│   ├── design.md
│   ├── acceptance-criteria.md
│   └── tasks.md
├── docs/
│   ├── openloops-analysis.md
│   ├── dependency-security-review.md
│   └── architecture.md
├── src/
│   ├── index.ts
│   ├── types.ts
│   ├── errors.ts
│   ├── core/
│   │   ├── executor.ts
│   │   ├── key.ts
│   │   └── state.ts
│   ├── adapters/
│   │   └── openloops.ts
│   └── stores/
│       ├── store.ts
│       └── memory.ts
├── tests/
├── examples/
│   └── refund-agent.ts
├── AGENTS.md
├── README.md
├── SECURITY.md
├── LICENSE
├── CHANGELOG.md
├── package.json
├── package-lock.json
├── tsconfig.json
└── .gitignore
```

Adjust the architecture when justified by the actual integration requirements.

Avoid excessive abstraction, unnecessary design patterns, frontend applications, microservices, and unrelated functionality.

## Phase 5 — Engineering standards

Use:

- TypeScript strict mode.
- A supported Node.js LTS version compatible with OpenLoops.
- npm.
- Vitest or another justified lightweight testing framework.
- A minimal TypeScript build configuration.
- GitHub Actions.
- npm Trusted Publishing with OIDC.

Determine whether OpenLoops should be a dependency or peer dependency based on how the integration works.

Include it in development dependencies when necessary for integration tests.

Ensure generated declaration files and package exports work correctly for package consumers.

Do not introduce `any` without documented justification.

Do not suppress TypeScript errors simply to make the build pass.

Prefer dependency injection and explicit interfaces over hidden global state.

Do not add external runtime dependencies unless they provide clear value.

## Phase 6 — Testing and acceptance criteria

At minimum, implement tests for:

1. First execution runs the underlying handler.
2. Duplicate execution returns the previous result.
3. The handler is not called twice for the same completed operation.
4. Different operation identifiers execute independently.
5. Concurrent requests do not both execute the same operation.
6. Different tenants cannot reuse each other's execution results.
7. Conflicting payloads using the same key are rejected.
8. Confirmed failures follow the documented retry policy.
9. Unknown outcomes do not silently trigger another side effect.
10. Expiration follows the documented behavior.
11. Invalid keys are rejected.
12. Stored and emitted metadata excludes sensitive values by default.
13. Storage errors fail safely.
14. The OpenLoops adapter preserves compatible tool metadata and contracts.
15. A real OpenLoops integration is demonstrated against the verified package.

Use synthetic examples and deterministic test fixtures.

Run type checking, tests, build verification, and package export verification.

Prioritize complete tests of critical execution paths over an arbitrary coverage percentage.

Produce a final test summary with actual results.

Never fabricate successful test runs.

## Phase 7 — Documentation

Create a concise, professional README suitable for an open-source npm package.

Include:

- What the package does.
- The problem it solves.
- Why agent execution requires idempotency.
- Installation.
- Quick start.
- Working OpenLoops integration.
- API reference.
- Execution state diagram.
- Storage interface.
- Concurrency guarantees.
- Failure recovery.
- Security considerations.
- Known limitations.
- Development instructions.
- Testing instructions.
- License.

Clearly distinguish an idempotency guarantee within a storage boundary from exactly-once delivery across external systems.

Include a Mermaid architecture or state diagram where helpful.

Use professional, straightforward language.

Do not describe the project as production-ready unless the implementation and tests justify that claim.

## Phase 8 — GitHub Actions and npm publishing

Prepare two workflows.

### CI workflow

Run on pull requests and pushes.

Include:

- Dependency installation from the lockfile.
- Type checking.
- Unit and integration tests.
- Build verification.
- Package content inspection.
- Appropriate dependency security checks.

Use minimal workflow permissions.

### Publishing workflow

Prepare a workflow triggered by a version tag or another documented release mechanism.

Requirements:

- Use npm Trusted Publishing with OIDC.
- Use a currently supported Node.js and npm version.
- Use GitHub-hosted runners.
- Configure `id-token: write` and `contents: read`.
- Validate the release version against `package.json`.
- Install locked dependencies.
- Execute tests.
- Build and inspect the package.
- Publish with provenance.
- Prevent accidental publishing of private files, credentials, fixtures containing secrets, or environment files.

Verify the workflow against current official npm Trusted Publishing documentation.

Do not request a long-lived npm token unless the documented publishing process genuinely requires a separate bootstrap step.

Do not publish anything without my explicit approval.

Do not create or push a public GitHub repository without my explicit approval.

Document any manual npm or GitHub configuration needed for the initial release.

## Phase 9 — Project instructions

Create an `AGENTS.md` file containing persistent instructions for future coding agents.

It must include:

- Project purpose.
- Architecture.
- Source of truth for requirements.
- Development commands.
- Testing expectations.
- Security constraints.
- Definition of done.
- Rules for updating specifications.
- Rules for handling failed or uncertain executions.
- Release approval boundaries.

Do not introduce multiple agents or skills merely to demonstrate agentic workflows. Only introduce them if they provide measurable value to this small project.

## Phase 10 — Final review

Before considering the implementation complete, conduct a review from the perspectives of:

- TypeScript package maintainer.
- OpenLoops developer.
- Distributed-systems engineer.
- Application security engineer.
- Technical assessment reviewer.

Identify unresolved issues and fix those within the MVP scope.

Produce a concise final report containing:

1. Implemented features.
2. OpenLoops integration approach.
3. Architecture decisions.
4. Security findings.
5. Actual test results.
6. Build status.
7. Package verification status.
8. Known limitations.
9. Remaining manual publishing steps.
10. Suggested technical interview discussion points.

## Execution instructions

Start by inspecting the current project directory.

Proceed through security verification, framework research, specification, implementation, and testing in that order.

Maintain the specifications and task checklist throughout the implementation.

Use available tools to verify facts rather than assuming the behavior of OpenLoops.

Continue autonomously through reversible local development tasks.

Ask for approval only when blocked by missing essential information, unresolved security risks, external account changes, public repository creation, or publishing.

Do not expand the scope beyond the assessment.

Prioritize a small, reliable, understandable package that demonstrates genuine engineering skill.

Begin with Phase 0 and Phase 1.
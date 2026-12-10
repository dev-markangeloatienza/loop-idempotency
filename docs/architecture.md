# Architecture

```mermaid
flowchart LR
    Host[Authenticated host / OpenLoops approvals] --> Tool[Public Tool adapter]
    Tool --> Executor[Idempotency executor]
    Executor --> Key[Canonical JSON + HMAC]
    Executor --> Store[Atomic store + CAS]
    Executor --> Effect[Original tool handler]
    Executor --> Events[Optional redacted audit callback]
```

See [design](../specs/design.md) for state transitions and failure model. Core and adapter have no external runtime imports. Store interface isolates atomic persistence; memory is the MVP. Public Tool proxy avoids recreating private state or reading undocumented fields. Exact peer support is deliberate until another OpenLoops release is tested.

Safety over availability: concurrent losers fail explicitly, uncertain outcomes require intervention, storage/audit failures remain visible, and handler timeouts cannot imply that an external transaction was cancelled. The HMAC secret protects low-entropy key/payload identifiers from plain-hash guessing; it is not stored. Trusted operators can still inspect replay results, which must contain no secrets.

The host owns authorization, worker termination, downstream reconciliation, capacity management and durable/distributed adapter design. Fencing only protects store updates. Do not put automatic release or reconciliation behind an agent-controlled tool.

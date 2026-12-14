# Agent gateway: phased plan

**Superseded.** The phased plan below was how the gateway was built. Rules, auto-publish, review, always-allow, the never-list and "agents cannot unpublish or delete" are history.

Current model: a token acts as its owner; deny rules only narrow; every mutating op declares undo. Site content is undoable. Access settings are audited, not undone ([ADR 0005](decisions/0005-rollback-and-approval.md), [ADR 0018](decisions/0018-agent-gateway.md), [ADR 0029](decisions/0029-every-write-undoable.md)). How to use the gateway: [agent-gateway.md](agent-gateway.md). Architecture: one middle tier `invoke(...)` with thin adapters ([02-architecture.md](02-architecture.md#one-middle-tier)).

Do not treat the old tables and phase notes in git history as current product rules.

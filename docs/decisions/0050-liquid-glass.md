# 0050: Liquid glass

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** [0026](0026-liquid-glass-preview.md), [0027](0027-liquid-glass-per-site.md)

## Decision

Liquid glass is vendored. The builder has one showcase page (`app/pages/showcase.vue`) and the Nuxt module in `nuxt.config.ts`. That page is on `main`. The record that proposed it was still marked Proposed; the code is the current truth.

Published sites get glass only when the site turns it on. Markup carries `data-glass` hooks. One runtime is injected, and only then. Off means the HTML is byte-identical to a site that never had the toggle. `glass/runtime/attach.ts`, `glass/runtime/loader.ts` and `tests/glass.test.ts` are that rule.

## Today and target

**Today.** The showcase page, the Nuxt module and the per-site runtime are on `main`. `tests/glass.test.ts` checks that off is byte-identical.

**Target.** The same. Nothing in this record is waiting on the core-layer plan.

## Consequences

- The glass test is the gate.
- Do not treat the showcase as undecided, and do not treat the published runtime as docs-only. Both are in the tree.

# 0047: Content model

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** [0010](0010-zod-versioned-blocks-structured-rich-text.md), [0019](0019-custom-css.md)

## Decision

A page is a JSON document of versioned blocks. Props are Zod schemas, migrated forward on read. `defineBlock` in `shared/blocks/define.ts` refuses a props schema that is not a Zod object. Rich text is a JSON tree, not HTML. The same schemas run for the editor, chat and tokens. The public page is HTML the renderer wrote.

Page types are data, validated the same way, not a second content system.

Custom CSS is author text. One sanitiser. Section CSS is prefixed at render. The right to edit CSS is the right to edit the parent. It is not an admin-only gate. Length caps live in `shared/css/limits.ts`.

Plugins are a separate record ([0048](0048-plugins.md)). A plugin block still has to pass this model.

## Today and target

**Today.** `defineBlock` requires a Zod object. The CSS sanitiser and prefix tests pass. Caps live in `shared/css/limits.ts`. The same schemas are what the editor, chat and tokens run.

**Target.** The model does not change. Reaching it only through `invoke()` is [0042](0042-one-core-and-ai-parity.md), plan PR 16 (content) and plan PR 12 (brand and page types).

## Consequences

- Block tests, `tests/css-sanitize.test.ts` and `tests/css-prefix.test.ts` are the gates.
- The public HTML is [0041](0041-static-output-and-publishing.md). Undo of this content is [0044](0044-undo-and-audit.md).

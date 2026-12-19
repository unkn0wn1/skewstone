# 0047: Content model

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** [0010](0010-zod-versioned-blocks-structured-rich-text.md), [0019](0019-custom-css.md)

## Decision

A page is a JSON document of versioned blocks. Props are Zod schemas, migrated forward on read. `defineBlock` in `shared/blocks/define.ts` refuses a props schema that is not a Zod object. Rich text is a JSON tree, not HTML. The same schemas run for the editor, chat and tokens. The public page is HTML the renderer wrote.

Page types are data, validated the same way, not a second content system. Columns is specified below.

Custom CSS is author text. One sanitiser. Section CSS is prefixed at render. The right to edit CSS is the right to edit the parent. It is not an admin-only gate. Length caps live in `shared/css/limits.ts`.

Plugins are a separate record ([0048](0048-plugins.md)). A plugin block still has to pass this model.

## Today and target

**Today.** `defineBlock` requires a Zod object. The CSS sanitiser and prefix tests pass. Caps live in `shared/css/limits.ts`. The same schemas are what the editor, chat and tokens run.

**Target.** The model stays, including Columns below. Reaching it only through `invoke()` is [0042](0042-one-core-and-ai-parity.md), plan PR 16 (content) and plan PR 12 (brand and page types).

## Consequences

- Block tests, `tests/css-sanitize.test.ts` and `tests/css-prefix.test.ts` are the gates.
- The public HTML is [0041](0041-static-output-and-publishing.md). Undo of this content is [0044](0044-undo-and-audit.md).

## Columns

Accepted by Spencer, 15 Dec 2026. The rest of this record is still Proposed.

One core block, type `Columns`, version 1. Ordinary sections sit side by side, and a chosen order is used when those columns stack on a narrow screen. Ratios are presets. There is no free width and no raw CSS. Layout props on other sections stay. This does not replace them.

The page `blocks` list stays flat. A Columns section is one entry. Its children live in its props. This replaces the sentence in [0008](0008-editor-shape.md) that nested layouts can come later behind a schema version bump. The rest of 0008 stands. That file is history and is left unchanged.

### The section

`tier` is `core`, so the block stays off the all-blocks golden. The Add panel heading is the existing `group` field, set to `Layout`. `category` stays one of the six in `shared/blocks/define.ts` (`Text`). Page types name block types, not categories. There is no seventh category.

The page document stays `schemaVersion` 1 (`CURRENT_PAGE_SCHEMA_VERSION` in `shared/page.ts`). A version rises only when old content would fail. A new block type does not fail old pages, so there is no Columns step in `PAGE_DOC_MIGRATIONS`.

19 Dec 2026. Page lists store a date, tags and hide-from-lists on the page document. Each has a default, so an old page still parses and the schema version stays 1. The list itself is the Page list section, also at version 1.

```ts
{
  ratio: '1:1' | '2:1' | '1:2' | '1:1:1' | '1:2:1' | '1:1:1:1'  // default '1:1'
  gap: 'small' | 'medium' | 'large'                           // default 'small'
  stack: number[]                                             // a permutation of 0..n-1
  columns: Array<{
    align: 'top' | 'middle' | 'bottom'                        // default 'top'
    blocks: StoredBlock[]                                     // ordinary sections
  }>
  background?: 'card' | 'warm' | 'dark'
}
```

`ratio` is the preset and the column count. `1:1` is two equal tracks. `2:1` and `1:2` are the wide-left and wide-right pairs. `1:1:1` is three equal tracks. `1:2:1` is a wide centre. `1:1:1:1` is four equal tracks. There is no `3:1`, no `1:1:2`, and no free width. The count is chosen when the section is added (`ratio`, or two columns when `ratio` is omitted) and does not change afterwards. Growing or shrinking would drop or invent a column under an undo inverse that must not clobber later edits inside it. A different count is a different section: remove this one and add another. Both are drafts. The `columns` array order is the left-to-right order, and it does not change, so a column is its index.

`stack` is one permutation of those indexes, stored once on the section. A separate permutation on each column can disagree with the others, so there is one list. Omitted, it is `[0, 1, …]`. The values are indexes because `sampleContentHash` (`shared/kits/sample-content.ts`) rewrites every id from `ID_PREFIXES` (`shared/ids.ts`) to `@id`. Fresh column ids would all become `@id`, and the hash would lose the permutation. Block ids stay `b_…` from `newId('block')`. They match `b_[a-z0-9]{4,16}` and are unique across the page, including blocks inside columns. `validatePageDoc` (`shared/page.ts`) walks the tree for that.

`gap` is the Spacer scale (`SECTION_SPACES` in `shared/theme-css.ts`). `small` is `--space`, `medium` is twice that, and `large` is `--section-y`. The default is `small`. Alignment is per column, stored as `top`, `middle` or `bottom`, and drawn as `align-self`.

A column holds ordinary sections, in order. One level. A block whose definition is a container is refused, and `Columns` is the only container. Hero and VideoHero are refused as children. They are the page opening: `leadingOverHero` (`server/services/render.ts`) reads `doc.blocks[0]`, the hero is full-bleed, and the first image is eager. Anything else the page type allows may sit in a column, including a plugin block, Divider, Spacer, Embed and CustomHtml. Each column holds at most 12 blocks, the same cap as a CardGrid. The page cap of 100 (`shared/page.ts`) counts every section in the tree, the Columns section included. A page of one Columns section and 48 children is 49, not 1.

`background` is the existing section background. Unset draws nothing extra. A child keeps its own background.

### Page types

`checkTemplateRules` (`shared/templates.ts`) walks the tree. `Columns` must be in `allowedBlocks`. Each child must be too. A required type counts whether it sits at the top or in a column. The error path is the real one, `blocks.2.props.columns.0.blocks.1.type`.

`Columns` joins `NEW_LIBRARY_BLOCKS`. A stored type that already allowed the original full library gains it on read (`withLibraryBlockUpdates`), the same way it gained Team. Story's shorter list does not. A type that names its own list does not gain it either. Sealed template versions are not rewritten.

### Operations

No new operation. The GUI and the agent share the page ops in the table, plus `create_page`, `create_pages`, `discard_change` and `undo_change`. The role stays `page.edit`. [0052](0052-code-layers.md) is the layer rule: one file per operation under `server/services/ops/<area>/` once that operation is migrated. Today these operations are registered in `server/services/agent/operations.ts`. The GUI fields, the inverses and the conflict keys are in `shared/ops.ts` (`applyOps`). The agent inputs are `addComponentInput`, `editComponentInput` and `moveComponentInput` in `server/services/agent/schemas.ts`. `apply_page_ops`, `undo_page_op` and `list_page_ops` stay GUI-only ([0033](0033-page-ot-stays-gui-only.md)). Chat and MCP keep that one schema. The new fields are optional, so an old caller is unchanged. `mcpSnakeSchema` (`shared/mcp-snake.ts`) stays the wrapper where a schema is still written in camelCase. Do not add a second schema.

| Action | Op | What is new |
| --- | --- | --- |
| Add a Columns section, or add a section inside a column | `add_block` / `add_component` | Optional `column` (the left-to-right index). When it is set, `index` is the position inside that column. The new section's props may include the initial `columns`, and the server assigns any missing block ids. |
| Edit a section's props, a column's align, the ratio, the gap or the stack | `update_props` / `edit_component` | The block id resolves anywhere in the tree. On a Columns section the keys `ratio`, `gap`, `stack` and `align` are accepted. `align` is the list of `top`, `middle` or `bottom` in left-to-right order, and it patches those fields without sending the blocks. A `columns` key is refused. The message tells the caller to use `add_component`, `edit_component` on the child id, `move_component` or `remove_component`. |
| Move within a column, between columns, or out to the page | `move_block` / `move_component` | Optional `column`. Set, the section lands in that column at `to_index`. Omitted, it lands among the top-level sections, which is today's move. |
| Remove, set CSS, edit rich text | `remove_block`, `set_block_css`, `edit_text`, `insert_rich_text` | The block id resolves anywhere. CSS on a child is that child's CSS, prefixed with the child's id, as the custom CSS section above already does for a section. |

`create_page` and `create_pages` send the same initial props as `add_component`. `after_block_id` still means a top-level sibling. It is not a way into a column. `column` is.

Add and move also take an optional `parent_id`, the Columns section's id. It is needed when a page holds more than one Columns section. Omitted, the block's own section is used when it is already a child, otherwise the page's only Columns section, otherwise the op is refused.

`sections_now` becomes `{ block_id, type, parent_id, column }[]` for the whole tree, so an index does not go stale after a nested insert. Top-level sections omit `parent_id` and `column`. Today that list is `{ block_id, type }` for `doc.blocks` only, built in `server/services/agent/gateway.ts`.

Conflict keys stay as specific as they are now. A child prop edit touches `block:${id}.${key}`. A stack, ratio, gap or align edit touches `block:${columnsId}` plus that key. An add, remove or move of a child also touches `block:${columnsId}.columns` and, for a move, `order:${id}`. Two people can edit two children of the same section. They cannot both restructure it.

### Undo

Every one of these writes declares `{ kind: 'draft' }`. Nothing is exempt. Today that constant is `DRAFT_UNDO` in `server/services/agent/undo.ts` ([0044](0044-undo-and-audit.md)). `discard_change` and `undo_change` are unchanged, because the version already stores the whole page document and the tree is inside it.

Per-op inverses, in `applyOps`:

- Add inside a column inverts to `remove_block` of the new id.
- Remove inverts to `restore_block` with the column index and the index inside it, not only a top-level index. `restore_block` is the inverse, not a client op.
- Move inverts to the move back, including the previous column index when there was one.
- Ratio, gap, stack and align invert to `update_props` of the previous values. The inverse does not snapshot the child blocks. Ratio cannot change the count, so it cannot orphan a column.

### Agent read model

`get_page` stays a flat `sections` list. Today the projection is `getPageFor` in `server/services/agent/gateway.ts`. A Columns entry's `props` are `ratio`, `gap`, `stack`, and `columns: [{ align, block_ids }]`. Child props are not inlined there. Each child is its own entry, once, with `parent_id`, `column` and `index` (its place in that column). The walk is top-level order, and within a Columns section the children follow `stack`, then each column's block order. `preview` on the container is a structural line (`1:1, 3 sections`), not the children's text. Other sections keep the 160-character line from `previewProps` (`shared/agent/content.ts`). `rich_text` and `links` stay on the section that owns them. `textLeaves` and `findLinks` in that file already walk any object.

`list_components` is registered in `server/services/agent/operations.ts`. Its summary lists `ratio`, `gap`, `stack`, `columns` and `background`. It does not inline the schema of every child type. The `ai` guide says children are added with `add_component` and `column`.

No new static guide and no new recipe. The guide text rides `list_components`, which is a tool result. The static load (`AGENT_LOAD_BUDGET_TOKENS` in `shared/budgets.ts`) is untouched. `get_page` and `list_components` stay outside that load. The agent never receives a second copy of a child.

`diffPages` (`shared/diff.ts`) reports a child as added, removed, changed or moved, not as a changed `columns` prop on the parent. A move between columns carries the column indexes. `emitComponentCss` and the glass tint walk (`server/services/render.ts`) include nested types, or a Team inside a column would publish without its CSS.

### Static HTML

One document order, and no script. The order is `stack`, which is the reading order. From 700px up, CSS grid places each column with `grid-column` from its index in `columns` (left to right). Below 700px the grid is one track, empty columns are omitted, and the document order is the visual order. The `order` property is not used. It does not change keyboard or screen-reader order, and it reads as if it did. Reordering the DOM at a breakpoint is rejected. The page is static HTML, and a reorder would move focus on resize.

Keyboard, screen readers, print and a page with no CSS follow `stack` at every width. On a wide screen the eyes may move left to right in a different order. The default stack is left to right, so the default has no mismatch. The inspector calls the control Reading order, and states that keyboard and screen readers follow it on every screen size.

The container is a `div.section.sk-columns`, not a `section`. It would otherwise be an unnamed landmark wrapped around the children's own `section` elements. A `background` adds `bg-card`, `bg-warm` or `bg-dark` as it does today. Each column is a `div.sk-col` with `data-col` (the grid slot, counting from 1) and `data-align`. The ratio is `data-ratio` on the container. Reading order is the document order. The gap reuses `.sp-s`, `.sp-m` and `.sp-l` (`shared/theme-css.ts`), which only set `--sk-gap`. Children are the existing `renderBlock` output, including `renderPluginBlock`. Preview adds `data-block-id` on the container and on each child, through the existing `previewBlock`.

`.sk-c2` (`SK_PRIMITIVES_CSS` in `shared/theme-css.ts`) is the wrong tool. It is equal tracks only, and it has a second breakpoint at 1024px. The footer columns layout is a different document.

The new sheet is emitted only on a page that has a Columns section. Its allowance is its exact byte length, added to the block allowance and the page cap, and asserted in `tests/theme-budget.test.ts` and `shared/css/limits.ts`. This record does not guess the number. Spencer's decision of 14 December 2026 stands: raise the cap by the honest size.

### Editor

The outline (`app/components/editor/LeftRail.vue`) nests each column under the section, in left-to-right order, then the blocks. Up and down call `move_block`. The Add list inside a column is the page type's list without Hero, VideoHero and Columns. The inspector on the section is the ratio as radios with a small drawing (the same control [the block model](../03-block-model.md) already specifies for a field named layout or style), the three gap steps, the reading-order list, and each column's align. The inspector on a child is that child's fields. The canvas uses the existing 1280 / 768 / 390 switch ([0008](0008-editor-shape.md)). 768 is above 700, so the tablet shows the grid and the phone shows the stack. There is no width handle. An empty column is a drop target in the editor. On the published page its track remains from 700px up and is omitted below.

### Migration, kits and plugins

No page migration and no block migration. A page that has no Columns section renders the same HTML as today, because the sheet is conditional. Kits that do not use it keep their hashes. A kit that uses it is hashed by the existing `sampleContentHash`. The children sit in the props, block ids normalise to `@id`, and `stack` stays a list of indexes, so two sites from the same kit still share the hash and the permutation survives. Do not add Columns to a kit until a kit design asks for it. The plugin manifest (`shared/plugins/manifest.ts`), the template language and the package hash do not change. A plugin cannot be a container. A plugin section can be a child ([0048](0048-plugins.md)).

### Alternatives rejected

- **Columns inside columns.** The address, the diff, the outline and the 100-cap become an unbounded tree. One level is the request. A later record can add a level if a kit needs it.
- **A span on every section, flowing in a page grid.** A span does not keep "these blocks are one column" when the page stacks. The stack order is an order of columns, not of loose blocks. It also fights the section rhythm: each section already has its own padding.
- **Author CSS, or `.sk-c2`, as the layout.** Custom CSS above is the escape hatch. A grid written by hand is not a validated choice, and it cannot express a checked permutation. `.sk-c2` cannot express `2:1` or a stack.
- **Another layout enum on Hero, cards, FAQ, the gallery, or the footer.** Those stay. They compose one section's own fields. They do not put two sections side by side.

### Consequences

A token and a session gain the same column edits, or neither does. Shipping the renderer without the op fields, or the reverse, is a parity break. Undo of a nested edit is a draft inverse plus the existing publish undo. Ratio cannot change the count, so an inverse cannot drop a column that later gained a section. Published HTML stays static. Reading order is the stack. Wide-screen visual order may differ, and the editor says so. Existing pages, kits, plugin packages and the all-blocks golden stay byte-identical.

### Implementation

Each pull request left publish working. The block is in the library, the Add panel and `list_components`.

1. **Schema and checks.** Done. The prop schema, the stack permutation, the tree walk in `validatePageDoc` and `checkTemplateRules`, the caps, and a `sampleContentHash` fixture that normalises child ids and keeps `stack`.
2. **Ops and inverses.** Done. Id resolution, `column`, the `align` list, the refusal of a `columns` key on `update_props`, conflict keys, and tests for add, move in, move out, reorder, stack and a ratio that does not match the count.
3. **Render.** Done. The grid sheet, the measured allowance, goldens for each ratio and one non-default stack, an axe check that the DOM follows `stack`, and the nested walk for type CSS and glass.
4. **Agent read model and diff.** Done. The `get_page` projection, `sections_now`, and `diffPages`. A test that a full Columns reply contains each child once and does not inline child props on the parent.
5. **Turn it on.** Done. The block is registered, with its `ai` guide and the library widen. The editor has the outline, the inspector and the 390 preview. No kit page uses it.

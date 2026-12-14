# 0034: A Columns section

- **Status:** Proposed
- **Date:** 2026-12-14
- **Touches:** [0008](0008-editor-shape.md) (flat sections; the schema-version sentence), [0010](0010-zod-versioned-blocks-structured-rich-text.md) (version rises only when old content would fail), [0005](0005-rollback-and-approval.md) and [0033](0033-page-ot-stays-gui-only.md) (the same ops for a person and a token), [0029](0029-every-write-undoable.md) (draft undo), [0020](0020-plugins.md) (plugins stay logic-less), [0019](0019-custom-css.md) (CSS is the escape hatch)

## Context

Spencer wants a section set to columns, with different components in each column, and a chosen order when those columns stack on a narrow screen.

The direction under test: one container, two to four columns, preset ratios only, each column an ordered list of ordinary blocks, one level deep, plus a mobile stack order, vertical alignment and a gap from the theme scale. No free widths and no raw CSS. This record follows that direction where the code supports it, and narrows it where the code would make the loose version wrong.

The [template library plan](../plans/2026-12-template-library-plan.md) (section 3.1) puts variety in brand tokens, a layout prop on a section, a per-type default, and CSS. That is what the code does today. It cannot put a text section beside a form. This record adds one container. It does not replace those layout props.

### What exists today

A page document is `schemaVersion`, a title, SEO, and `blocks`: at most 100 sections (`shared/page.ts`). Each section is `{ id, type, v, props, css? }`. The id matches `b_[a-z0-9]{4,16}` and is unique among `doc.blocks`. `validatePageDoc` checks that list, then each block's props through the registry, then the page type. There is no nested block. `PAGE_DOC_MIGRATIONS` is empty. `CURRENT_PAGE_SCHEMA_VERSION` is 1.

[ADR 0008](0008-editor-shape.md) locked a flat list. Layout variety is a prop on a section (`layout: "image-left"`). The consequences say nested layouts can come later behind a schema version bump. [ADR 0010](0010-zod-versioned-blocks-structured-rich-text.md) says a version rises only when old content would fail. A new block type does not fail old pages. Bumping `schemaVersion` would migrate every page for a list that stays a list. This record does not bump it. The nesting sits in one block's props. That amends the schema-version sentence in 0008, and nothing else there.

`shared/ops.ts` addresses a section by that id, and only in `doc.blocks` (`indexOf`). The client ops are `add_block`, `update_props`, `move_block`, `remove_block`, `set_block_css`, `set_meta`, `set_seo`. `restore_block` is the inverse of a removal, not a client op. The agent calls the same writes through `add_component`, `edit_component`, `move_component`, `remove_component`, `set_block_css`, `edit_text` and `insert_rich_text` (`server/services/agent/operations.ts`). `apply_page_ops` stays GUI-only ([ADR 0033](0033-page-ot-stays-gui-only.md)). Those writes are drafts: `DRAFT_UNDO` is `{ kind: 'draft' }` (`server/services/agent/undo.ts`, [ADR 0029](0029-every-write-undoable.md)). A version stores the whole page document.

`get_page` returns every top-level section with its full `props`, a 160-character `preview` (`previewProps` in `shared/agent/content.ts`), `rich_text` and `links` (`server/services/agent/gateway.ts`). `sections_now` after an add, move or remove is `{ block_id, type }` for `doc.blocks` only. `textLeaves` and `findLinks` already walk any object, so text and links inside a prop are found. `diffPages` (`shared/diff.ts`) and `emitComponentCss` (`server/services/render.ts`) do not: both look only at `doc.blocks`. A child edit would show up as a change to the parent's `columns` prop, and a child type would miss its type CSS and its glass tint.

Page types are rules (`shared/templates.ts`). `checkTemplateRules` sees only the top-level types. A stored type that already allowed the original full library gains later sections on read (`withLibraryBlockUpdates`, `NEW_LIBRARY_BLOCKS`). Story's shorter list does not gain Team, Testimonials, Timeline or Pricing. `create_page` accepts at most 30 starting sections.

These layouts already put things side by side. None of them is this feature:

| What | Where | What it actually is |
| --- | --- | --- |
| Hero `layout` `cover`, `split`, `text` | `shared/blocks/library.ts`, `renderHeroOpen` | One hero. `split` is the heading beside its own photo. |
| TextAndImage `layout` `image-left` / `image-right` | same | One text column and one image. |
| CallToAction `layout` `band`, `split`, `panel` | same | One heading and its button. |
| CardGrid `columns` `2`, `3`, `4` | same, max 12 cards | The same card, repeated. |
| FAQ `layout` `columns`, Gallery `layout` `columns` | same | That section's own items. |
| `.sk-c2` / `.sk-c4` | `SK_PRIMITIVES_CSS` in `shared/theme-css.ts` | Equal tracks, from 700px. Four columns only from 1024px. No placement, no stack. |
| Footer `layout` `simple` / `columns` | `shared/site-parts.ts` | A fixed footer: tagline, contact, links. Not a page section. |
| Divider and Spacer `space` | `SECTION_SPACES` | `small`, `medium`, `large`: `--space`, twice `--space`, `--section-y`. |

The public renderer walks `doc.blocks` in order (`server/services/render.ts`). The first block decides the over-hero header (`leadingOverHero` reads `doc.blocks[0]`). Hero and VideoHero are full-bleed openings, not cells. The column breakpoint already in the theme is 700px. The editor preview widths are 1280, 768 and 390 ([ADR 0008](0008-editor-shape.md)). 768 is above 700, so a tablet preview shows columns and a phone preview stacks. The outline (`app/components/editor/LeftRail.vue`) is one flat list.

A plugin block is a manifest, a logic-less template and CSS ([ADR 0020](0020-plugins.md), `shared/plugins/manifest.ts`). The package hash covers those files. The manifest has no child-block slot. Class and id expressions cannot switch a layout (the template library plan, section 1.3). A plugin block is still an ordinary section: the page type can allow it, and `renderPluginBlock` already draws it.

Kit sample content is a hash of the section type and its canonical props (`sampleContentHash` in `shared/kits/sample-content.ts`). Ids that match the id pattern become `@id`. Media ids and embed ids are normalised. Nothing is stored on the section. The all-blocks golden stays clear of `tier: 'core'` sections (`docs/03-block-model.md`).

The static agent load is capped at 128k tokens (`shared/agent/context-budget.ts`). `get_page` and `list_components` are tool results, outside that load. A new always-on guide would spend the guides budget. This feature must not add one.

## Decision

### The section

One core block, type `Columns`, version 1, `tier: 'core'`, so it stays off the all-blocks golden. The Add panel heading is the existing `group` field, set to `Layout`. `category` stays one of the six in `shared/blocks/define.ts` (`Text`). Page types name block types, not categories. No seventh category.

The page document stays `schemaVersion: 1`. `blocks` stays a flat list of sections. A Columns section is one of those entries. Its props hold the columns.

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

`ratio` is the preset and the column count. `1:1` is two equal tracks, `2:1` and `1:2` are the wide-left and wide-right pairs, `1:1:1` is three equal tracks, `1:2:1` is a wide centre, `1:1:1:1` is four equal tracks. There is no `3:1`, no `1:1:2`, and no free width. The count is chosen when the section is added (`ratio`, or two columns when `ratio` is omitted) and does not change afterwards. Growing or shrinking would drop or invent a column under an undo inverse that must not clobber later edits inside it. A different count is a different section: remove this one and add another. Both are drafts. The `columns` array order is the left-to-right order, and it does not change, so a column is its index.

`stack` is one permutation of those indexes, stored once on the section. A separate permutation on each column can disagree with the others, so there is one list. Omitted, it is `[0, 1, …]`. The values are indexes because `sampleContentHash` rewrites every id from `ID_PREFIXES` to `@id` (`shared/kits/sample-content.ts`). Fresh column ids would all become `@id`, and the hash would lose the permutation. Block ids stay `b_…` from `newId('block')`. They are unique across the page, including blocks inside columns. `validatePageDoc` walks the tree for that.

`gap` is the Spacer scale (`SECTION_SPACES`): `small` is `--space`, `medium` is twice that, `large` is `--section-y`. The default is `small`. Alignment is per column, stored as `top`, `middle` or `bottom`, drawn as `align-self`.

A column holds ordinary sections, in order. One level. A block whose definition is a container is refused, and `Columns` is the only container. Hero and VideoHero are refused as children: they are the page opening (`leadingOverHero`, the full-bleed hero, the eager first image). Anything else the page type allows may sit in a column, including a plugin block, Divider, Spacer, Embed and CustomHtml. Each column holds at most 12 blocks, the same cap as a CardGrid. The page cap of 100 counts every section in the tree, the Columns section included. A page of one Columns section and 48 children is 49, not 1.

`background` is the existing section background. Unset draws nothing extra. A child keeps its own background.

### Page types

`checkTemplateRules` walks the tree. `Columns` must be in `allowedBlocks`. Each child must be too. A required type counts whether it sits at the top or in a column. The error path is the real one, `blocks.2.props.columns.0.blocks.1.type`.

`Columns` joins `NEW_LIBRARY_BLOCKS`. A stored type that already allowed the original full library gains it on read, the same way it gained Team. Story's shorter list does not. A type that names its own list does not gain it either. Sealed template versions are not rewritten.

### Ops

No new operation. The GUI and the agent share the existing page ops, and the role stays `page.edit`. `apply_page_ops`, `undo_page_op` and `list_page_ops` stay GUI-only. Chat and MCP keep one schema (`mcpSnakeSchema`); the new fields are optional, so an old caller is unchanged.

| Action | Op | What is new |
| --- | --- | --- |
| Add a Columns section, or add a section inside a column | `add_block` / `add_component` | Optional `column` (the left-to-right index). When it is set, `index` is the position inside that column. The new section's props may include the initial `columns`, and the server assigns any missing block ids. |
| Edit a section's props, a column's align, the ratio, the gap or the stack | `update_props` / `edit_component` | The block id resolves anywhere in the tree. On a Columns section the keys `ratio`, `gap`, `stack` and `align` are accepted. `align` is the list of `top`, `middle` or `bottom` in left-to-right order, and it patches those fields without sending the blocks. A `columns` key is refused. The message tells the caller to use `add_component`, `edit_component` on the child id, `move_component` or `remove_component`. |
| Move within a column, between columns, or out to the page | `move_block` / `move_component` | Optional `column`. Set, the section lands in that column at `to_index`. Omitted, it lands among the top-level sections, which is today's move. |
| Remove, set CSS, edit rich text | `remove_block`, `set_block_css`, `edit_text`, `insert_rich_text` | The block id resolves anywhere. CSS on a child is that child's CSS, prefixed with the child's id, as [ADR 0019](0019-custom-css.md) already does for a section. |

`create_page` and `create_pages` send the same initial props as `add_component`. `after_block_id` still means a top-level sibling. It is not a way into a column; `column` is.

`sections_now` becomes `{ block_id, type, parent_id, column }[]` for the whole tree, so an index does not go stale after a nested insert. Top-level sections omit `parent_id` and `column`.

Conflict keys stay as specific as they are now. A child prop edit touches `block:${id}.${key}`. A stack, ratio, gap or align edit touches `block:${columnsId}` plus that key. An add, remove or move of a child also touches `block:${columnsId}.columns` and, for a move, `order:${id}`. Two people can edit two children of the same section. They cannot both restructure it.

### Undo

Every one of these writes declares `{ kind: 'draft' }`. Nothing is exempt. `discard_change` and `undo_change` are unchanged, because the version already stores the whole page document and the tree is inside it.

Per-op inverses, in `applyOps`:

- Add inside a column inverts to `remove_block` of the new id.
- Remove inverts to `restore_block` with the column index and the index inside it, not only a top-level index.
- Move inverts to the move back, including the previous column index when there was one.
- Ratio, gap, stack and align invert to `update_props` of the previous values. The inverse does not snapshot the child blocks. Ratio cannot change the count, so it cannot orphan a column.

### What the agent sees

`get_page` stays a flat `sections` list. A Columns entry's `props` are `ratio`, `gap`, `stack`, and `columns: [{ align, block_ids }]`. Child props are not inlined there. Each child is its own entry, with `parent_id`, `column` and `index` (its place in that column). The walk is top-level order, and within a Columns section the children follow `stack`, then each column's block order. `preview` on the container is a structural line (`1:1, 3 sections`), not the children's text. `rich_text` and `links` stay on the section that owns them. `list_components` summary lists `ratio`, `gap`, `stack`, `columns` and `background`. It does not inline the schema of every child type. The `ai` guide says children are added with `add_component` and `column`.

No new static guide and no new recipe. The guide text rides `list_components`, which is a tool result. The 128k load is untouched.

`diffPages` reports a child as added, removed, changed or moved, not as a changed `columns` prop on the parent. A move between columns carries the column indexes. `emitComponentCss` and the glass tint walk include nested types, or a Team inside a column would publish without its CSS.

### Static HTML

One document order, no script. The order is `stack`: the reading order. From 700px up, CSS grid places each column with `grid-column` from its index in `columns` (left to right). Below 700px the grid is one track, empty columns are omitted, and the document order is the visual order. The `order` property is not used. It does not change keyboard or screen-reader order, and it reads as if it did. Reordering the DOM at a breakpoint is rejected: static HTML, and a focus move on resize.

The consequence is deliberate. Keyboard, screen readers, print and a page with no CSS follow `stack` at every width. On a wide screen the eyes may move left to right in a different order. The default stack is left to right, so the default has no mismatch. The inspector calls the control Reading order, and states that keyboard and screen readers follow it on every screen size.

The container is a `div.section.sk-columns`, not a `section`. It would otherwise be an unnamed landmark wrapped around the children's own `section` elements. A `background` adds `bg-card`, `bg-warm` or `bg-dark` as it does today. Each column is a `div.sk-col` with `data-col` (the visual slot, from 1) and `data-align`. The ratio is `data-ratio` on the container. The gap reuses `.sp-s`, `.sp-m` and `.sp-l`, which only set `--sk-gap`. Children are the existing `renderBlock` output, including `renderPluginBlock`. Preview adds `data-block-id` on the container and on each child, through the existing `previewBlock`. `data-col` is the grid slot, counting from 1. Reading order is the document order.

`.sk-c2` is the wrong tool: equal tracks only, and a second breakpoint at 1024px. The footer columns layout is a different document.

The new sheet is emitted only on a page that has a Columns section. Its allowance is its exact byte length, added to the block allowance and the page cap, and asserted in `tests/theme-budget.test.ts` and `shared/css/limits.ts`. This record does not guess the number. Spencer's decision of 14 December 2026 stands: raise the cap by the honest size.

### Editor

The outline nests each column under the section, in left-to-right order, then the blocks. Up and down call `move_block`. The Add list inside a column is the page type's list without Hero, VideoHero and Columns. The inspector on the section is the ratio as radios with a small drawing (the same control docs/03 already specifies for a layout field), the three gap steps, the reading-order list, and each column's align. The inspector on a child is that child's fields. The canvas uses the existing 1280 / 768 / 390 switch: the tablet shows the grid, the phone shows the stack. There is no width handle. An empty column is a drop target in the editor; on the published page its track remains from 700px up and is omitted below.

### Migration, kits, plugins

No page migration and no block migration. A page that has no Columns section renders the same HTML as today, because the sheet is conditional. Kits that do not use it keep their hashes. A kit that uses it is hashed by the existing `sampleContentHash`: the children sit in the props, block ids normalise to `@id`, and `stack` stays a list of indexes, so two sites from the same kit still share the hash and the permutation survives. Do not add Columns to a kit until a kit design asks for it. The plugin manifest, the template language and the package hash do not change. A plugin cannot be a container. A plugin section can be a child.

### Alternatives rejected

- **Columns inside columns.** The address, the diff, the outline and the 100-cap become an unbounded tree. One level is the request. A later record can add a level if a kit needs it.
- **A span on every section, flowing in a page grid.** A span does not keep "these blocks are one column" when the page stacks. The stack order is an order of columns, not of loose blocks. It also fights the section rhythm: each section already has its own padding.
- **Author CSS, or `.sk-c2`, as the layout.** [ADR 0019](0019-custom-css.md) is the escape hatch. A grid written by hand is not a validated choice, and it cannot express a checked permutation. `.sk-c2` cannot express `2:1` or a stack.
- **Another layout enum on Hero, cards, FAQ, the gallery, or the footer.** Those stay. They compose one section's own fields. They do not put two sections side by side.

## Consequences

- 0008's flat list still describes every section except this one. The schema-version sentence in 0008 is amended as above.
- A token and a session gain the same column edits, or neither does. Shipping the renderer without the op fields, or the reverse, is a parity break.
- The agent never receives a second copy of a child. The static 128k load does not move.
- Undo of a nested edit is a draft inverse plus the existing publish undo. Ratio cannot change the count, so an inverse cannot drop a column that later gained a section.
- Published HTML stays static. Reading order is the stack. Wide-screen visual order may differ, and the editor says so.
- Existing pages, kits, plugin packages and the all-blocks golden stay byte-identical.

## Implementation

Each pull request leaves publish working. The block stays out of `shared/blocks/library.ts`, the Add panel and `list_components` until the last one, so nobody can save a section the earlier pull requests cannot yet edit.

1. **Schema and checks.** The prop schema, the stack permutation, the tree walk in `validatePageDoc` and `checkTemplateRules`, the caps, and a `sampleContentHash` fixture that normalises child ids and keeps `stack`. No catalogue entry.
2. **Ops and inverses.** Id resolution, `column`, the `align` list, the refusal of a `columns` key on `update_props`, conflict keys, and tests for add, move in, move out, reorder, stack and a ratio that does not match the count.
3. **Render.** The grid sheet, the measured allowance, goldens for each ratio and one non-default stack, an axe check that the DOM follows `stack`, and the nested walk for type CSS and glass.
4. **Agent read model and diff.** The `get_page` projection, `sections_now`, and `diffPages`. A test that a full Columns reply contains each child once and does not inline child props on the parent.
5. **Turn it on.** Register the block, the `ai` guide, the library widen, and the editor (outline, inspector, drop, the 390 preview). The proposal pointer in `docs/03-block-model.md` becomes a description of the behaviour in this pull request. No kit page until one needs it.

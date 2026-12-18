# Positioning: power, not a cage

**Status:** direction, for agreement before design. Not an ADR. Checked against `main` on 14 December 2026. Where the brief and the code disagree, the code is what the rest of this note uses.

## The problem

A strong model can build a one-off site in an afternoon. If Skewstone feels like a cage, people will skip it. The direction from 14 December is to give the AI the real power it needs when it wants it.

A one-off site has no safe way for a non-developer owner, or their next AI session, to change it later. It has no validated edits, no undo, and no guaranteed accessibility or speed, and it is painful to run many of them. Skewstone's guardrails protect the owner and the published output. They are not there to limit what the AI can make.

**AI builds the site. Skewstone keeps it good for years.**

## Where the brief and the code disagree

- Specificity is not in `shared/css/limits.ts` or [docs/17-testing-and-budgets.md](17-testing-and-budgets.md). Those files cap bytes. `limits.ts` also sets `MAX_RULES` at 1,000 and `DATA_URL_MAX_CHARS` at 4,096. A `(0, 1, 1)` cap is a test on our own layout sheets (`tests/hero-layouts.test.ts` and the same check in the other layout tests), so a site author's plain selector can still beat a variant. Author CSS is refused for size and rule count (`shared/css/sanitize.ts`). It is not refused for specificity.
- "Every publish is undoable" is the aim of [ADR 0029](decisions/0029-every-write-undoable.md) for what makes up the site. The rule is: every mutating write declares `draft`, `snapshot`, or `exempt` with a reason. Publishing a page, a site part or the brand is a snapshot. `undo_change` restores it, and refuses if a later publish overwrote it. Credentials, mail, domain verification and the page-brief model call are exempt on purpose. Access settings (users, roles, the operator flag, invites and agent tokens) are exempt too, and audited: undoing one would hand the access back (amendment of 15 December 2026). `create_site` is exempt too: deleting the site is the way back (`server/services/agent/admin-operations.ts`).
- AI parity is [ADR 0005](decisions/0005-rollback-and-approval.md) (the file is still named for rollback). [ADR 0033](decisions/0033-page-ot-stays-gui-only.md) keeps three page-editor ops GUI-only. The AI writes the same drafts through the block-edit ops. The in-app assistant is bound to one page, template, brand or image ([ADR 0012](decisions/0012-ai-panel-screens-v1.md)). That is focus. Site-wide work goes through an agent token.
- Site CSS and custom section types already exist. Both are described below. There is no billing engine. Stripe is the owner's Payment Links. Shops and checkout stay out of core ([docs/00-vision.md](00-vision.md), [ADR 0010](decisions/0010-zod-versioned-blocks-structured-rich-text.md)).

## Three levels

No hard ceiling. Each level is a way in. Further along, the checks care about safety, and less about house style.

### 1. Start

Pick a kit, or describe a site and the AI assembles one.

**Today.** Six kits are repo data: Riverside, Lumenvale, Haven, Ledger, Atelier, Gather (`shared/kits/index.ts`). Lumenvale keeps its pages and uses Ledger's look. `create_site` applies one key (`server/services/multisite/site-templates.ts`) and the caller must be an operator. `content: false` is the look only. Anyone who can read pages can `list_site_kits`, `get_site_kit` and `import_kit_media` ([docs/site-kits.md](site-kits.md)). Brand and Design has "Start from a kit". `restyle-site` changes an existing site's look and leaves pages alone. `build-a-site` plans with the person and creates up to 12 pages as one draft (`server/services/agent/mcp-docs.ts`). One page can start from `start_page_brief`.

**Missing.** The AI cannot invent a kit or save a site as one. There is no `validate_kit`. Describing a site builds pages on the current site. It does not create a site unless the owner is an operator.

### 2. Shape

Sections, layouts, pages, brand, and features such as forms and donations. A content change can be undone.

**Today.** `shared/blocks/library.ts` has the core sections, including layout fields on Hero, Gallery, TextAndImage, FAQ, CardGrid, CallToAction, Stats, Team, Testimonials, Timeline and Pricing. Starter page types are home, standard, campaign and story (`server/services/seed-data.ts`). Story allows a shorter list. An editor can add page types. Brand (colours, shape, fonts, `default` or `showcase`, site CSS) is `edit_brand` then `publish_brand`. Per-type defaults and CSS are `set_component_style`, a snapshot (`server/services/agent/undo-plugins.ts`). Forms are registered embeds (`create_embed`, editor and up). StripeDonation renders https links on `buy.stripe.com` or `donate.stripe.com`. There is no Stripe API. Pages go through `validatePageDoc`. `discard_change` drops a draft. `undo_change` reverses a publish that nothing later overwrote.

**Missing.** Blocks are a flat list ([docs/03-block-model.md](03-block-model.md)). Layouts are choices on a known section. CustomHtml exists, and the starter types do not allow it. There is no shop, membership or billing. Speed warns. It does not stop a publish ([docs/17-testing-and-budgets.md](17-testing-and-budgets.md)).

### 3. Code

New section types, plugins, site CSS, and new kits. Checks hold the work to accessibility, speed, security and validity.

**Today.** A plugin is a manifest, logic-less templates, CSS and optional same-origin scripts. The server does not run the package ([docs/plugins.md](plugins.md), [ADR 0020](decisions/0020-plugins.md)). An editor, or their token, can `scaffold_plugin`, `validate_plugin` and `install_plugin`. Unsigned is trust `self`. Scripts wait for `trust_scripts`. Plugin CSS is scoped and capped at `PLUGIN_CSS_MAX_BYTES` (`shared/budgets.ts`). The agent install accepts at most 32 text files and 512 KiB. A new kit is a file under `shared/kits/`, checked by `tests/kits/site-kits.test.ts`: schema, `validatePageDoc`, brand contrast, header, footer, and the page CSS cap. Site CSS is brand `customCss`, `SITE_CSS_MAX_BYTES`.

**Missing.** No kit without a release, no private kit, no signed sharing. A template cannot carry a script, a style attribute or an event handler. `fetch_url` is a never-tool (`shared/ai-tasks.ts`: `run_code`, `fetch_url`, `send_email`, `write_html`), for a person as well as the assistant ([docs/12-ai-harness.md](12-ai-harness.md)).

## What stays fixed

This is what makes the power safe.

**AI parity.** Same `invoke`, same `can()`, authorised only by the token's role (ADR 0005, [docs/01-principles.md](01-principles.md)). Deny rules only narrow. ADR 0033 is the page-editor exception, not a second content model.

**Validated content.** Versioned blocks and page types ([ADR 0010](decisions/0010-zod-versioned-blocks-structured-rich-text.md)). Rich text is JSON. The renderer writes the HTML.

**Undo.** One `changes` log for site content. `describe_op` shows the kind. Admin undo is `admin_undo_change` (ADR 0029). It restores a page, a block, a section, media, the brand, nav, a page type or a publish. It does not restore access settings. Site rollback switches the release symlink and the database together (ADR 0005).

**Static HTML.** nginx serves files built at publish ([ADR 0003](decisions/0003-static-output.md)). Forms, maps and sign-ups are embeds or small islands. A quiet page ships no JavaScript (docs/17). Plugin scripts and `glass.js` stay off until turned on.

**Bounded context.** `MIN_CONTEXT_TOKENS` is the window we design for, and a normal connection stays inside `AGENT_LOAD_BUDGET_TOKENS` (`shared/budgets.ts`, [docs/agent-gateway.md](agent-gateway.md)). `tools/list` is five names.

## Personality and site voice

Agreed on 14 December. Until the split, `shared/soul/soul.md` told the builder assistant, the page planner, and any outside agent how the organisation sounds. The assistant got the stripped text in its system prompt (`server/services/ai-context.ts`). The page planner passed it into the interview (`server/services/page-brief.ts`). Outside agents got it as `get_site.personality` (`server/services/agent/gateway.ts`) and as `sitebuilder://soul` (`server/services/agent/mcp.ts`). Comments were removed. The budget was 39,000 characters, 13,000 tokens (`shared/agent/context-budget.ts`).

The split is in place. `soul.md` stays with the assistant and the page planner. Outside agents read `get_site.site_voice` and `sitebuilder://site-voice` instead. There is no alias for the old field or resource.

Split it. `soul.md` is personality: how our assistant talks to the owner. It stays with that assistant and the page planner, which is ours. It does not go to outside agents.

Site voice is a short house style for published words: spelling, plain English, no invented facts, and house terms such as "supporters" rather than "donors". Every agent, ours or outside, gets it, next to the design guidance (`good_practice.design` on `get_site`, and `sitebuilder://guide/design`). Frame it as a content rule, "write the site's words like this", not "be like this". That is what frees the context. `update_soul` still edits personality. Site voice gets its own short cap.

## What should loosen

`shared/budgets.ts` keeps our own sheets lean. `STYLE_MAX_BYTES` is their sum, and that is the published style-block cap (docs/17). Right for shell, theme, block, chrome, focal and shape. Wrong as a cap on the owner.

Author CSS, checked on save and again at render (`shared/css/sanitize.ts`):

| Surface | Where | Cap | Scope |
| --- | --- | --- | --- |
| Site | `customCss` on the brand, `edit_brand` then `publish_brand` | `SITE_CSS_MAX_BYTES` | Not prefixed. `@layer`, `@scope`, `@page`, and `@font-face` only for an uploaded `.woff2` |
| One type | `set_component_style` | `COMPONENT_CSS_MAX_BYTES` per type, `COMPONENT_CSS_PAGE_MAX_BYTES` on a page | `[data-sb-type]` |
| One plugin | `set_plugin_css` | `PLUGIN_CSS_MAX_BYTES` | That plugin's blocks |
| One section | `set_block_css` | `SECTION_CSS_MAX_BYTES` | Prefixed with the section id at render |

`MAX_RULES` applies. Specificity does not. `@import`, `javascript:`, `expression()` and `</style>` are refused everywhere. Section, type and plugin CSS cannot use `@font-face` or `@layer`. Section CSS follows `page.edit` (publisher and up). Brand CSS follows `brand.edit` (editor and up): [ADR 0019](decisions/0019-custom-css.md) as amended by ADR 0005. [ADR 0027](decisions/0027-liquid-glass-per-site.md) still says the sanitiser rejects `@layer`. Site CSS may use it. The code wins.

Keep the sanitiser. Stop refusing author CSS for length, rule count or specificity. Keep the allowances for our sheets, and stop reserving an author slot inside `STYLE_MAX_BYTES`. At publish, measure the page. The speed advisor already warns, names the cause, and the owner can publish anyway (docs/17). Contrast and the other accessibility stops stay, overridable with a logged reason. ADR 0005 says the server does not decide whether a change is wise. `sitebuilder://guide/design` stays inside `DESIGN_GUIDE_MAX_CHARS` (docs/17). It states the live caps from `shared/budgets.ts`. It has to keep stating those figures, or the model quotes an older site cap as a design rule.

Open: should a huge sheet default to "warn", or to "stop the publish" under Settings › Checks? Warn matches today. Stop is a new gate.

## Ideas

Same role, validated data, undo, static output, bounded context.

### 1. Kit authoring. Size M.

The AI can create kits. A kit is already plain data (`shared/kits/schema.ts`, docs/site-kits.md, version 1): brand, header, footer, per-type defaults, pages, pictures. `save_site_as_kit` reads a finished site into that shape. A brief is the same shape plus `validate_kit`, a read that returns the errors `tests/kits/site-kits.test.ts` already collects. Private kits live on the install. Signed sharing, as with official plugins (docs/plugins.md), can wait. Applying a kit stays the existing writes.

Spencer asked whether kit building should be a separate MCP server. No. It stays on this server. ADR 0005 says the token's role is the only authorisation, and a second server would mean a second auth and permission surface that drifts. To keep agent context bounded, kit authoring is its own tool group on the same server. Groups today are labels, not servers: `tools/list` is `get_site`, `list_ops`, `describe_op`, `load_tools` and `call_tool`, and `content`, `site_admin`, `design`, `plugins` and `site_ops` are filters on `list_ops` (`shared/agent/toolsets.ts`, docs/agent-gateway.md). `list_ops` and `load_tools` use `canCallOperation`, so a token is shown a name only when its role may call it, and `load_tools` returns at most eight schemas for the names this task will call. Recipes load the same way: the server names `sitebuilder://recipe/…` and the steps are read on demand (`server/services/agent/mcp-docs.ts`). The kits group works like that. It is visible only to roles that may author kits, and its schemas are loaded when the task needs them. Invoke still checks the role. Kits stay plain data, so the same validation applies, and saving or applying one is a draft or a snapshot under ADR 0029.

Open: which role may author a kit. Editor matches brand and plugins. Operator matches `create_site`. The group only helps the model find the tools.

### 2. Custom section types. Size S.

This path exists. `scaffold_plugin`, `validate_plugin` and `install_plugin` already declare a section as data, and unsigned is fine on that install. Still tight: the `PLUGIN_CSS_MAX_BYTES` CSS cap, the 32-file / 512 KiB agent install, and logic-less templates. Loosen the CSS cap with the change above. Keep templates logic-less. A script is already `scripts` plus `trust_scripts` (ADR 0020, 7 December 2026).

### 3. Site CSS with real power. Size M.

The four surfaces above, sanitised, with no house-style cap, governed by the speed warning and the accessibility checks. The work is removing the author caps.

### 4. Design from a reference. Size L.

Read a site or an image and produce a brand and a kit, not a copy. Kit data then uses the normal writes. It does not fit today: there is no fetch tool (ADR 0005, `shared/ai-tasks.ts`). An uploaded image is easier, because it is already media. Open: who confirms the right to learn from it, and how the result stays short of a clone.

### 5. Tell the model. Size S.

When the caps move, the design guide and `set_block_css` should name the sanitiser and the publish checks. Otherwise the model keeps the old cage in its own instructions.

## Order

After what is on `main`. Smallest proof first.

1. **Site voice.** Done. `get_site.personality` and `sitebuilder://soul` no longer carry `soul.md`. The builder assistant and the page planner still receive it. Site voice is `settings.siteVoice` (at most 1,500 characters), read beside the design guidance as `get_site.site_voice` and `sitebuilder://site-voice`, framed as how to write the site's words. `update_site_voice` uses `settings.manage` and can be undone. `update_soul` still edits the personality. A site with no house style gets a short unset sentence. A custom personality is not copied across.
2. **`validate_kit`.** A read op in a new `kits` group, listed and loaded like the others. Input is a kit document. Output is the kit test's errors, or a clean result. It does not save or create a site.
3. **Author CSS.** Sanitiser stays. Byte and rule-count refusals on author CSS go. Our sheet allowances stay. Publish measures the page and warns. Update the design guide in the same change.
4. **`save_site_as_kit`.** Returns the document for a site the caller can read. Nothing is stored, and the live site does not change.
5. **Private kits.** Stored on the install, visible to `list_site_kits` and `create_site`. Saving one is a snapshot. No sharing yet.

Signed sharing, and design from a reference, wait until the kit steps are in use. If plugins still feel like a cage after the CSS cap moves, that is a later brief.

# Template library plan

- **Status:** Proposed. Planning only; nothing here is built yet.
- **Date:** December 2026
- **Update (2026-12-17):** the author CSS sizes in the tables below are the figures this plan was written against. The live caps are in [11-theming.md](../11-theming.md) and [17-testing-and-budgets.md](../17-testing-and-budgets.md): site CSS 131,072 bytes, one section 32,768, one plugin CSS file 32,768, one section type 16,384, per-type CSS on a page 32,768, and the page style block 400,027.
- **For:** Spencer
- **Scope:** close the gap between today's sections and plugins and four visually distinct site templates for small organisations and businesses, without breaking the core promises (AI parity, versioned blocks, undo, static HTML, CSS budgets, agent context, accessibility).

## Summary

- **The diagnosis is confirmed.** Lumenvale is the default theme in different colours. Riverside escapes only through the 10,650-byte `showcase` theme layer. Both have the same structure: a full-bleed photo hero first, then boxed cards, boxed numbers, and a centred gradient band to close.
- **There are four root causes.** Hero has one composition. Almost no section has a layout choice. Shape (radius, shadow, spacing, type scale) is hard-coded in `:root` instead of being a brand input. Nothing asks the agent to design.
- **Four templates ("site kits"), different in structure and shape, not only palette.** Haven (community charity), Ledger (local professional services), Atelier (studio or portfolio) and Gather (venue, club or event).
- **Where variety lives.** Brand-wide identity becomes brand tokens: seven new shape choices plus three more hosted fonts. Per-section composition becomes validated `layout` props, which are drafts and so undoable. Each kit's "house style" becomes per-type defaults, which already exist. No new theme layers.
- **Families.** Variants on seven existing sections (Hero, Cards, Numbers, Gallery, Call to action, Questions and answers, Text and image) plus a `dark` section background. Four new core sections: Testimonials, Team, Pricing and Timeline.
- **CSS.** No framework. One shared primitives sheet (963 bytes drafted) plus per-family variant sheets (6,224 bytes drafted), each emitted only on pages that use it. A typical kit home page is about 28 KB of CSS, against a 100,349-byte cap. For comparison, Bootstrap is 232,360 bytes minified, and Tailwind compiled 16,631 bytes for a seven-section sample.
- **Fix the budget first.** About 15.5 KB of built-in CSS ships outside every named cap today, including the whole `showcase` layer.
- **Templates become data.** A validated kit format replaces the imperative seed functions. Kits are applied through the same services as the existing ops, so every step keeps today's undo.
- **First five PRs.** Contact details on starter page types; honest budget accounting; brand shape tokens; three hosted fonts; Hero `split` and `text` layouts.

## 1. Findings

### 1.1 The two demo sites, verified

| | Lumenvale (`server/services/demo-corporate.ts`) | Riverside (`server/services/demo-riverside.ts`) |
| --- | --- | --- |
| Theme | `default` | `showcase` (`shared/themes.ts`, 10,650 bytes) |
| Brand | Ten colour tokens (accent `#0b5d73`), no hosted font, no custom CSS | Forest tokens, hosted Source Serif 4 headings, custom CSS that only sets `--font-serif` |
| Header and footer | Simple light header over the hero; dark columns footer | The same |
| Page opening | A photo Hero on every page | A photo Hero on every page |
| Home spine | Hero, Stats, CardGrid, TextAndImage, CardGrid (news), CallToAction | The same pattern, plus the official plugins (gift tiers, thermometer, team, testimonials) |
| What makes it different | Colour only | Colour plus the showcase layer: bigger type, serif numbers without boxes, card hover, a framed split photo, a plus/minus accordion and a radial call-to-action band |

The claim holds. Section order, the internal layout of each section, the hero composition, the header and the footer are the same in both. Even Riverside's differences are one fixed layer that every showcase site shares, so a second showcase site would look like Riverside.

### 1.2 Why every site converges

1. **One hero composition.** `render.ts:828–856` always draws `.hero` as a full-bleed photo with a two-way dark scrim and white text at the bottom left (`shared/theme-css.ts:182–188`). `image` is required, so a text-only or split opening cannot be built. Hero's `tone` prop is stored but never rendered.
2. **Very few layout choices.** Across 26 core sections the only layout props are Hero `mode` and `size`, TextAndImage `layout` (image left or right), ImpactTiers `layout` (grid or picker), `background` (card or warm), Divider and Spacer `space`, and ButtonGroup's per-button style. Cards are always one, two, then three columns, boxed with a shadow. Numbers are always boxed. Quote always has a left rule. The call to action is always a centred band, the FAQ always a boxed accordion, the gallery always a square grid.
3. **Shape is not a brand input.** Radius, shadow, type scale and section spacing are literal values in `rootBlock()` (`shared/theme-css.ts:23–56`). The brand schema (`shared/brand.ts:72–96`) has ten colours, fonts, logos, theme, menu style and custom CSS. `docs/11-theming.md` says the tokens include "type scale, spacing, radius, shadows, motion", but none of them is exposed. Only site CSS or a theme layer can change them.
4. **Three hosted fonts**: Source Serif 4, Inter and Atkinson Hyperlegible. Two of them are neutral sans faces.
5. **The agent is never asked to design.** `get_site` returns a `good_practice` object holding only its `meaning` line (`server/services/agent/gateway.ts:282`). The `build-a-site` recipe (`server/services/agent/mcp-docs.ts:152`) has steps for pages, facts and photos, and none for brand, layout or CSS. The `list_components` summary note is about fields only (`gateway.ts:405`). `set_block_css` is described for when "the person asks for custom CSS" (`operations.ts:735`), so an agent never reaches for it on its own initiative.
6. **Templates are code, reachable only by an operator.** `SITE_TEMPLATES` (`server/services/multisite/site-templates.ts`) maps `riverside` and `lumenvale` to imperative seed functions. Only `scripts/site.ts` calls `provisionFromTemplate`. There is no agent op and no GUI.

### 1.3 Other findings that change the plan

- **About 15.5 KB of built-in CSS sits outside every named cap.** `tests/theme-budget.test.ts` counts the eight shell sheets and nine block sheets only, and the worst case in `docs/11-theming.md` (90,071 bytes) leaves out the same sheets:

  | Sheet | Bytes | Emitted when |
  | --- | --- | --- |
  | `showcase` theme layer | 10,650 | `brand.theme` is `showcase` |
  | `HERO_VIDEO_CSS` | 2,217 | a video hero plays |
  | `CONSENT_CSS` | 916 | the built-in consent banner is on |
  | Hosted `@font-face` rules | up to 982, plus the heading rule | hosted fonts are chosen |
  | `HERO_SIZE_CSS` | 417 | a Hero sets `size` |
  | `brandChromeCss` | about 110 | a logo pill with a columns footer or an over-hero header |
  | Focal rules | about 40 per off-centre photo | photos have focal points |

  A showcase page with a video hero, a sized hero, the consent banner and every reserve full comes to about 115.8 KB. That is over the 100,349-byte cap, so `renderPageHtml` throws `CssRejected` and the publish fails (`render.ts:2404`). No real page is near that today, but every new sheet or theme layer makes it worse, so the accounting comes first.
- **Both named caps have 19 bytes spare.** The shell is 29,732 of 29,751 and the block sheets are 11,187 of 11,206. By precedent (LogoCloud, #221), every new sheet raises its allowance and the page cap by its exact bytes.
- **Contact details cannot be placed on stock page types.** `ALL` in `server/services/seed-data.ts:4` and `NEW_LIBRARY_BLOCKS` in `shared/templates.ts:53` both omit `ContactDetails`.
- **Core sections cannot name an Add-panel group.** `defineBlock` accepts `group` (`shared/blocks/define.ts:38`), but `blockCatalog()` passes it only for plugins (`app/utils/block-fields.ts:129–146`).
- **Plugins cannot switch layout by an enum.** Class and id expressions are refused (`shared/plugins/template.ts:561`), an enum section is only a truthiness test (line 514), and `data-*` attributes are not allowed. Only on/off variants driven by booleans are possible.
- **Per-type defaults already reach the agent.** `add_component`, `create_page` and `create_pages` all call `withComponentDefaults` (`gateway.ts:839, 919, 961`), and the editor does the same through `newSectionProps`. A kit can therefore set its house layouts once with `set_component_style`, and every new section, whether placed by a person or the AI, starts in that layout.
- **Agent context is not the constraint for new sections.** Block guides arrive through `list_components`, not the static load. The summary for all 26 core types is about 5,250 characters (about 1,750 tokens). The full detail is about 60,700 characters, of which the four sections with rich text carry about 6,400–7,900 each because the rich-text schema is inlined. Guides use 38,656 of 54,000 characters, and server instructions 2,488 of 6,000.

## 2. Inventory

### 2.1 Core sections (26, all at version 1)

Guide sizes are approximate: the guide and schema serialised the way `list_components` returns them, as full and summary characters.

| Section (type) | Add-panel category | Layout choices today | Lists | CSS beyond the shell | Guide (full / summary) |
| --- | --- | --- | --- | --- | --- |
| Hero (`Hero`) | Headers | `mode` image, video, image-carousel, video-carousel; `size` short, medium, tall, full; `tone` (not rendered) | slides ≤ 8 | carousel 2,552 (shell); video 2,217 and size 417 (both uncounted) | 2,897 / 248 |
| Video hero (`VideoHero`) | Headers | `tone` | – | video 2,217 (uncounted) | 1,988 / 210 |
| Text (`RichText`) | Text | `background` card, warm | – | prose quote 160 when a quote is present | 6,404 / 156 |
| Text and image (`TextAndImage`) | Text | `layout` image-left, image-right; `background` | – | – | 6,716 / 178 |
| Image (`Image`) | Media | `background` | – | – | 988 / 151 |
| Gallery (`Gallery`) | Media | `background` | images 2–24 | – | 1,115 / 132 |
| Quote (`Quote`) | Text | `background` | – | – | 812 / 143 |
| Numbers (`Stats`) | Lists | `background` | items 1–4 | – | 1,083 / 156 |
| Cards (`CardGrid`) | Lists | `background` | cards 1–12 | – | 1,470 / 166 |
| Call to action (`CallToAction`) | Calls to action | `tone` primary, neutral, accent | – | – | 1,211 / 174 |
| Questions and answers (`FAQ`) | Lists | `background` | items 1–20 | – | 6,542 / 162 |
| Donation form (`DonationEmbed`) | Embeds | `background` | – | donate preview 937; embed JS | 1,162 / 207 |
| Embed (`Embed`) | Embeds | `background` | – | embed JS | 912 / 295 |
| Impact tiers (`ImpactTiers`) | Calls to action | `layout` grid, picker; `background` | items 1–8 | picker 4,512 | 2,430 / 224 |
| Donation progress (`DonationProgress`) | Calls to action | `background` | – | – | 1,577 / 233 |
| Match or countdown (`MatchBanner`) | Calls to action | `tone` | – | countdown JS | 1,455 / 237 |
| Match thermometer (`MatchThermometer`) | Calls to action | `background` | – | thermometer 4,595; JS | 2,549 / 345 |
| Story with before and after (`StoryBeforeAfter`) | Text | `background` | – | – | 7,886 / 290 |
| Trust marks (`TrustStrip`) | Lists | `background` | items 1–8 | – | 1,989 / 178 |
| Contact details (`ContactDetails`) | Lists | `background` | hours 1–14 | contact 386 | 1,525 / 218 |
| Logo cloud (`LogoCloud`) | Media | `background` | logos 2–16 | logo cloud 51 | 1,478 / 176 |
| Stripe donation (`StripeDonation`) | Calls to action | `background` | tiers 1–6, monthly 1–6 | – | 2,801 / 273 |
| Custom HTML (`CustomHtml`) | Embeds | `background` | – | – | 925 / 192 |
| Divider (`Divider`) | Text | `space` small, medium, large | – | space 243 | 723 / 153 |
| Spacer (`Spacer`) | Text | `space` | – | space 243 | 748 / 156 |
| Button group (`ButtonGroup`) | Calls to action | `background`; each button primary or secondary | buttons 1–4 | button row 145 | 1,292 / 198 |

`background: card | warm` adds `RHYTHM_CSS` (158 bytes). The Liquid Glass hooks (`shared/glass.ts`) cover Hero, VideoHero, CallToAction, CardGrid, Stats, DonationEmbed, Gallery, TextAndImage, StoryBeforeAfter, FAQ, the gift-tiers and testimonials plugins, and the header.

### 2.2 Official plugins (`plugins/official`)

| Plugin type | Fields | CSS (minified) | Layouts |
| --- | --- | --- | --- |
| `gift-tiers/Tiers` | heading, currency, tiers ≤ 8 | about 1,502 | none |
| `match-thermometer/Thermometer` | goal and raised figures, computed fill | about 1,280 | none |
| `team-grid/Team` | heading, intro, people ≤ 12 (photo 640×640) | about 791 | none |
| `testimonials/Testimonials` | heading, items ≤ 8 (quote, name, role, photo 320×320) | about 1,210 | none |

All four are version 1 for `sitebuilder >=0.1.0 <0.3.0`. Their CSS counts against the 8,192-byte plugin reserve, not the block allowance. A page with all four ships about 4.8 KB of that reserve.

### 2.3 Site parts, brand and theme

- **Header** (`shared/site-parts.ts`): `style` simple, centred, mega or hamburger; `appearance` light or dark; `overHero`; a call-to-action button (optional heart icon); utility links.
- **Footer**: `layout` simple or columns; `appearance` light or dark; up to 8 social links.
- **Banner**: tone info, urgent, celebrate or accent.
- **Brand** (`shared/brand.ts`): ten colour tokens plus an optional logo pill; fonts (body stack, heading stack, up to three hosted fonts of the three available); light and dark logos; `theme` default or showcase; `menuStyle`; `customCss` up to 32,768 bytes.

### 2.4 CSS budget, measured

| Group | Sheets and bytes | Cap |
| --- | --- | --- |
| Shell (every page) | `THEME_CSS` 19,778 (nav and header about 8,500); footer columns 2,203; over hero 2,935; carousel 2,552; tiles 1,516; utility 333; banner accent 224; heart 191. Total 29,732 | 29,751 |
| Block sheets (on use) | thermometer 4,595; picker 4,512; donate preview 937; contact 386; space 243; prose quote 160; rhythm 158; button row 145; logo cloud 51. Total 11,187 | 11,206 |
| Site CSS | author's | 32,768 |
| Section CSS | per section | 8,192 |
| Plugin CSS | per page | 8,192 |
| Per-type CSS | 4,096 per type | 8,192 per page |
| Liquid Glass | step-aside rules | 2,048 |
| Page (`STYLE_MAX_BYTES`) | the sum of the caps | 100,349 |
| Not counted anywhere | see section 1.3 | – |

### 2.5 What the agent can do today, and how it is undone

| Capability | Ops | Validation | Undo (ADR 0029) |
| --- | --- | --- | --- |
| Place, change, move or remove sections of any core or installed plugin type | `add_component`, `edit_component`, `move_component`, `remove_component`, `create_page`, `create_pages` | the type's Zod schema, or the plugin's schema subset, plus page-type rules | `draft` |
| Brand tokens, fonts, theme, site CSS | `edit_brand`, then `publish_brand` | `brandDocSchema`, contrast warnings, the CSS sanitiser | `draft`, then `publishBrandUndo` (snapshot) |
| Per-type CSS and defaults for new sections | `set_component_style` | the sanitiser; defaults must pass the type schema | snapshot |
| Plugin CSS | `set_plugin_css` | the sanitiser | snapshot |
| One section's CSS | `set_block_css` | the sanitiser; needs `page.edit` | `draft` |
| Page types | `define_page_type`, `update_page_type`, then `publish_page_type` | `TemplateRules` | `draft`, then snapshot |
| Install an official plugin | `install_plugin_from_repository` | the manifest check | snapshot |
| Create a site from a template | none (only the operator CLI) | – | `create_site` is exempt and takes no template |

## 3. Where variety should live

### 3.1 The rule

- **Brand token**: a choice a designer would write in a brand guideline, true on every page (colour, type pairing, corner shape, shadow, density, type scale, heading style, photo framing). One place to change it, drafted and published with the brand, undone with the brand.
- **Section variant**: how one section is composed (hero split or text, cards plain or overlaid, numbers in a band). It is a validated prop in the section, so one page can mix two card layouts, and each change is an ordinary undoable draft.
- **House variant**: the layout a site's new sections start in. It is a per-type default set with `set_component_style`, which kits use to express their style.
- **CSS**: everything else. The four scoped tools (site, type, plugin, section) stay the escape hatch.

Layouts are not tokens, because a token would force every card grid on a site into one look. Shape is not a per-section prop, because rounded cards in one section and square cards in the next is inconsistency, not variety.

### 3.2 Brand shape tokens

Add an optional `shape` object to the brand document. When it is absent, today's values apply and the output is byte-identical, so no brand migration is needed and the goldens are unchanged.

| Token | Values (default first) | What it sets |
| --- | --- | --- |
| `corners` | `soft` (20/14/12 px, today), `none` (0), `subtle` (6/4/4), `round` (28/20/18) | `--radius-card`, `--radius-tile`, `--radius-media` |
| `controls` | `pill` (999 px, today), `rounded` (10 px), `square` (0) | `--radius-pill` (buttons, nav pills, progress bars) |
| `shadow` | `soft` (today), `none` (hairline borders only), `lifted` | `--shadow-card`, `--shadow-raised` |
| `density` | `regular` (`clamp(48px, 6vw, 72px)`), `compact` (about 32–52 px), `airy` (about 64–128 px) | `--section-y` |
| `scale` | `regular` (today), `calm`, `bold`, `display` | `--fs-display`, `--fs-h2`, `--fs-h3`, `--fs-big` |
| `headings` | `heavy` (800, −0.02em, today), `regular` (600), `light` (400), `caps` (700, uppercase, +0.03em) | one extra rule after the theme |
| `images` | `plain` (today), `framed` (a surface-coloured border and the card shadow) | one extra rule after the theme |

The first five tokens only change values inside the `:root` block that `themeCssFromTokens` already replaces, so they cost nothing net (about ±30 bytes of value length). `headings` and `images` each add one rule only when they are not the default, measured at 75 and 98 bytes in draft, and both count in the shell allowance. The `showcase` layer opens with its own `:root` block (`shared/themes.ts:16–25`, 543 bytes), which is in effect a shape preset. When `brand.shape` is set, that block is left out, so the brand's choice wins and those bytes are saved.

### 3.3 Hosted fonts

Add three OFL families as self-hosted, Latin-subset WOFF2 files in 400 and 700 weights, measured from the `@fontsource` packages:

| Family | Role | 400 / 700 bytes |
| --- | --- | --- |
| Fraunces | Soft display serif (Atelier) | 17,968 / 18,256 |
| Manrope | Friendly geometric sans (Ledger, Gather body) | 14,404 / 14,456 |
| Space Grotesk | Grotesk with character (Gather headings) | 13,388 / 12,840 |

They add 91,312 bytes to the repository. A site loads only the families it names, so at most four files. Keep the brand limit at three hosted families, changing `.max(HOSTED_FONT_KEYS.length)` to `.max(3)`, and keep "two at most" as the guidance.

### 3.4 Per-section variants

Every variant is an optional prop at version 1, following the precedent of Hero modes (commit `c2baca5`: "additive v1 props … old output unchanged … new goldens"). An absent prop renders exactly as today. A variant's sheet is emitted only when a section on the page uses a non-default value, so existing pages stay byte-identical. The full list is in section 6.

### 3.5 House variants

A kit sets per-type defaults with the existing `set_component_style` (for example `CardGrid: { layout: 'plain', columns: '3' }`). New sections start that way in the editor and through the agent. Existing sections keep their props. This needs no new mechanism.

### 3.6 No new theme layers

A theme layer is about 10 KB that restyles everything at once, cannot be mixed, and makes every site that picks it look alike, which is the opposite of the goal. `showcase` stays, is counted (PR 2), and is later split into shape tokens and variants (PR 30). After that it is mainly a preset of choices.

## 4. Four templates

The audience is small organisations and businesses. Each template is a site kit (section 10): a look (brand tokens, shape, fonts, header, footer, house variants) plus starter pages. Swap their palettes and they would still look different, because the openings, card treatments, numbers, density, type scale and heading style differ.

### 4.1 How they differ

| | Haven | Ledger | Atelier | Gather |
| --- | --- | --- | --- | --- |
| For | Local charity, food bank, rescue, hospice | Accountant, solicitor, clinic, trades | Architect, photographer, design studio, maker | Venue, club, festival, community hall |
| Mood | Warm, human, editorial | Calm, precise, quick to scan | Quiet, image-first, like a gallery | Loud, colourful, like a poster |
| Type pairing | Source Serif 4 headings, Atkinson Hyperlegible body | Manrope for headings and body | Fraunces display headings, Inter body | Space Grotesk headings, Manrope body |
| `headings` / `scale` | regular / regular | regular / calm | light / display | caps / bold |
| `corners` / `controls` | soft / pill | subtle / rounded | none / square | round / pill |
| `shadow` | soft | none (hairlines) | none | lifted |
| `density` | regular | compact | airy | regular |
| Image treatment | `framed`; full-bleed cover hero | `plain`; portraits and office photos in split sections | `plain`, square corners, natural aspect, edge-to-edge (bleed) | `plain`, photos inset in colour bands, mosaic |
| Colour scheme | Warm paper, forest or terracotta accent, gold highlight | Cool white, navy ink, one teal accent | Off-white, near-black, one vermilion accent, dark bands | Light paper, electric accent, yellow highlight, dark bands |
| Header | Centred, light, over the hero on home | Simple, light, utility bar with phone, "Book a call" button | Hamburger, light, no button | Simple, dark, "Tickets" button |
| Footer | Columns, dark | Columns, light | Simple, light | Columns, dark |
| Opening | Hero `cover`, tall | Hero `split` on paper, two buttons | Hero `text`: a statement, no photo | Hero `split` with `tone: accent`, photo inset |
| Cards | `cards` (boxed, photos) | `plain`, 3 or 4 columns | `overlay`, 2 columns | `cards` with date labels; `rows` for listings |
| Numbers | `plain` (ruled, large) | `plain`, compact | rare; `plain` on project pages | `band` (accent) |
| Proof | Testimonials `feature`; funders' logos | Testimonials `cards`; accreditation logos | Testimonials `strip`; client logos | Testimonials `cards`; sponsors |
| Signature sections | Impact tiers, donation progress, before-and-after story, Timeline `milestones` | Pricing `plans` and `list`, Timeline `steps`, Team `list`, FAQ `columns` | Gallery `mosaic` and `columns`, Text and image `bleed`, `dark` project band | Timeline `agenda`, Pricing `plans` (tickets), Gallery `mosaic`, Numbers `band` |
| House variants (per-type defaults) | Stats `plain`; Testimonials `feature`; CallToAction `tone: accent` | Hero `split`; CardGrid `plain`, `3`; CallToAction `split`; FAQ `columns`; Team `list` | Hero `text`; CardGrid `overlay`, `2`; Gallery `columns`; CallToAction `split`; Testimonials `strip` | Hero `split`, `tone: accent`; Stats `band`; Gallery `mosaic`; Timeline `agenda` |
| Client JS | Donation embed only | Booking embed only | None | Map embed only |

### 4.2 Haven (community charity)

Riverside's content moves here; the kit is the successor to the Riverside seed. New pieces are marked **new** or **variant**.

| Page | Sections, in order |
| --- | --- |
| Home `/` | Hero `cover`, tall · MatchBanner (seasonal, optional) · Stats `plain` **variant** · TextAndImage, image right · CardGrid `cards` (three programmes) · Testimonials `feature` **new** · DonationProgress · CallToAction, `tone: accent` |
| About `/about/` | Hero `split` **variant** · RichText · Timeline `milestones` **new** · Team `grid` **new** (staff) · Team `names` **new** (trustees) · LogoCloud (funders) · CallToAction `split` **variant** |
| Get help `/get-help/` | Hero `text`, short, `tone: neutral` **variant** · CardGrid `plain` **variant** (services) · ContactDetails (hours) · Embed (map) · FAQ |
| Give `/give/` (Campaign type) | Hero `cover` · ImpactTiers `picker` · DonationEmbed · TrustStrip · Testimonials `strip` **new** · FAQ `columns` **variant** |
| Volunteer `/volunteer/` | Hero `split` · Timeline `steps` **new** · Gallery `mosaic` **variant** · Embed (form) · FAQ |
| Stories `/stories/` and one story | Hero `text` · CardGrid `rows` with labels **variant**; the story: StoryBeforeAfter · Quote · CallToAction `panel` **variant** |

### 4.3 Ledger (local professional services)

| Page | Sections, in order |
| --- | --- |
| Home `/` | Hero `split`, two buttons **variant** · LogoCloud (accreditations) · CardGrid `plain`, 3 columns **variant** · Timeline `steps` ("How it works") **new** · Testimonials `cards` **new** · Pricing `plans` (three packages) **new** · FAQ `columns` **variant** · CallToAction `split` **variant** |
| Services `/services/` | Hero `text`, short · CardGrid `rows` with labels **variant** · CallToAction `split` |
| A service `/services/…/` | Hero `text` · TextAndImage · Pricing `list` **new** · FAQ · CallToAction `split` |
| Prices `/prices/` | Hero `text` · Pricing `plans` · Pricing `list` (extras) · FAQ `columns` · CallToAction `panel` **variant** |
| About `/about/` | Hero `text` · RichText · Team `list` **new** · Stats `plain` **variant** · Timeline `milestones` **new** |
| Contact `/contact/` | Hero `text`, short · ContactDetails (needs PR 1) · Embed (map) · Embed (booking, for example Calendly) |

### 4.4 Atelier (studio or portfolio)

| Page | Sections, in order |
| --- | --- |
| Home `/` | Hero `text`, display scale **variant** · Gallery `mosaic` (selected work) **variant** · CardGrid `overlay`, 2 columns (projects) **variant** · TextAndImage `bleed` (the studio) **variant** · Testimonials `strip` **new** · CallToAction `split` ("Start a project") **variant** |
| Work `/work/` | Hero `text`, short · CardGrid `overlay`, 2 columns, up to 12 projects |
| A project `/work/…/` | Hero `cover`, full · RichText (the brief) · Gallery `columns` (natural aspect) **variant** · Stats `plain` in a `dark` section **variant** · Quote · CallToAction `panel` (next project) |
| Studio `/studio/` | Hero `split` · RichText · Team `grid` **new** · LogoCloud (clients) · Timeline `milestones` (awards) **new** |
| Contact `/contact/` | Hero `text` · ContactDetails · CallToAction `split` |

### 4.5 Gather (venue, club or event)

| Page | Sections, in order |
| --- | --- |
| Home `/` | Hero `split`, `tone: accent` **variant** · CardGrid `cards` with date labels ("What's on") **variant** · Stats `band` **variant** · Gallery `mosaic` **variant** · Testimonials `cards` **new** · LogoCloud (sponsors) · CallToAction, `tone: accent` |
| What's on `/whats-on/` | Hero `text`, short · Timeline `agenda` (the day's programme) **new** · CardGrid `rows` with date labels **variant** |
| An event `/events/…/` | Hero `cover` · RichText · Timeline `agenda` · Pricing `plans` (tickets) **new** · FAQ · ContactDetails (venue) · Embed (map) · CallToAction |
| Hire the venue `/hire/` | Hero `split` · Pricing `list` (room rates) **new** · Gallery `columns` **variant** · ContactDetails · Embed (enquiry form) |
| Membership `/join/` | Hero `text` · Pricing `plans` · Testimonials `strip` · FAQ `columns` · CallToAction |

### 4.6 Riverside and Lumenvale

Riverside becomes Haven's demo content. The port must first be byte-identical (PR 20), because Riverside is the Lighthouse CI site (`lighthouserc.cjs`) and the golden demo. Lumenvale keeps its content and takes Ledger's look, which shows "same content, different design", the phase 5 promise in `docs/09-roadmap.md`.

## 5. Gap analysis

| Need | Status | Used by |
| --- | --- | --- |
| Photo hero (cover) | Exists | Haven, Atelier (projects), Gather (events) |
| Split hero (photo beside text, optional tone band) | Needs a variant (Hero `layout`) | Ledger, Gather, Haven, Atelier |
| Text-only hero | Needs a variant (Hero `layout`, `image` optional) | Atelier, Ledger, Haven, Gather |
| Second hero button | Needs a variant (Hero `secondary`) | Ledger |
| Cards without boxes; overlaid image tiles; rows; 2 or 4 columns; a short label (date or category) | Needs variants (CardGrid `layout`, `columns`, card `label`) | All four |
| Numbers without boxes; numbers on a colour band | Needs variants (Stats `layout`) | Haven, Ledger, Gather |
| Dark section | Needs a variant (`background: dark`) | Atelier, Gather |
| Mosaic gallery; natural-aspect columns | Needs variants (Gallery `layout`) | Atelier, Gather, Haven |
| Compact split call to action; inset panel | Needs variants (CallToAction `layout`) | Ledger, Atelier, Haven |
| Open questions in two columns | Needs a variant (FAQ `layout`) | Ledger, Gather, Haven |
| Edge-to-edge or overlapping text and image | Needs variants (TextAndImage `style`) | Atelier, Haven |
| Testimonials with names, roles and photos, in several layouts | Missing in core (plugin exists, no layouts) | All four |
| People with photos, roles and bios; names-only lists | Missing in core (plugin exists, no layouts) | Haven, Ledger, Atelier |
| Prices: plans and a price list | Missing | Ledger, Gather |
| Steps, milestones, an agenda | Missing | Haven, Ledger, Gather, Atelier |
| Contact page on stock page types | Bug (not allowed) | All four |
| Logos, trust marks, contact details, embeds, money sections | Exist | – |
| Shape, type pairing, image framing | Missing as brand inputs | All four |

## 6. Families: core, variant or plugin

| Family | Decision | Layouts | Why |
| --- | --- | --- | --- |
| Hero | Variant of core `Hero` | `cover` (default), `split`, `text`; plus `eyebrow`, `secondary` | The biggest single structural difference. Gives `tone` a meaning (the band colour in split and text). |
| Cards | Variant of core `CardGrid` | `cards` (default), `plain`, `overlay`, `rows`; `columns` 2, 3 or 4; card `label` | Services, projects, events and news are all card lists. One type with layouts beats four look-alike types. |
| Numbers | Variant of core `Stats` | `boxes` (default), `plain`, `band` | `plain` is what `showcase` hard-codes today. |
| Gallery | Variant of core `Gallery` | `grid` (default), `mosaic`, `columns` | `columns` uses natural aspect, because `pictureVNode` accepts no slot. |
| Call to action | Variant of core `CallToAction` | `band` (default), `split`, `panel` | Not every page should end on a centred gradient. |
| Questions and answers | Variant of core `FAQ` | `accordion` (default), `columns` | Open answers scan better and stay static. |
| Text and image | Variant of core `TextAndImage` (`style`) | `contained` (default), `bleed`, `overlap` | Image treatment per section. Left or right stays `layout`. |
| Section background | Variant of the shared `background` prop | adds `dark` | Dark bands change a page's rhythm more than any colour token. |
| Testimonials | **New core** `Testimonials` | `cards`, `feature`, `strip` | All four kits need it. `Quote` stays as the single pull quote. Supersedes the official plugin (PR 28). |
| Team | **New core** `Team` | `grid`, `list`, `names` | Three kits need it. Lumenvale already fakes it with photo-less cards. Supersedes `team-grid` (PR 28). |
| Pricing | **New core** `Pricing` | `plans`, `list` | Ledger and Gather need it. It shows prices and links only, with no checkout, so it stays outside "payments engine". `ImpactTiers` stays for giving. |
| Timeline | **New core** `Timeline` | `steps`, `milestones`, `agenda` | One ordered-list family covers "how it works", history and an event programme. |
| Logos, contact, trust marks | Exist | – | Contact details only needs the page-type fix. |

**Why core rather than plugins for the four new families.** Each is needed by at least two kits, and the agent must be able to build any kit on a bare site without first installing something it cannot see in `list_components`. Three-way layouts need markup branches the plugin engine cannot express today. Core sections also get first-class editor fields, golden and axe coverage, the type CSS hook (`render.ts:490`) and the theme. The cost is that their sheets count in the block allowance, which is the honest place for them. Vertical families (a café menu with dietary marks, sports fixtures, service times) stay plugins and are the first users of PR 29.

**Rejected or deferred.** A sticky donate bar, carousel testimonials, tabs and animated counters all need client JS. Newsletter signup and maps are covered by `Embed`. Locations are covered by `ContactDetails` plus `Embed`. Icon feature lists are deferred because they need an icon set and licensing. An events or news engine with real dates stays an open question in `docs/10-essentials.md`; card labels and `rows` cover listings for now.

## 7. The style layer

### 7.1 What we already have

`THEME_CSS` already provides the primitives that matter: `.wrap`, `.section`, `.cards`/`.tiers` (a 1→2→3 column grid), `.card`, `.btn`, `.btn-secondary`, `.split`, `.stats`, `.eyebrow`, `.lede`, `.prose`, the `.bg-*` rhythm classes and the `.sp-*` spacing scale. All of them run on the `:root` tokens. New sections reuse these first, as LogoCloud did when it reused `.cards` and `.trust-logo` for 51 bytes.

### 7.2 What to add

One small sheet of our own primitives, prefixed `sk-` so they cannot collide with author CSS. Then one sheet per family, holding only what is unique to its layouts. All byte counts below are measured from draft CSS written for this plan (not committed). Plan for up to 25% more after review, for focus states and edge cases.

| Sheet | Contents | Emitted when | Draft bytes | Allowance |
| --- | --- | --- | --- | --- |
| Shape token values | the new `:root` values | always (replaces values) | about 0 net | shell |
| Heading style rule | weight, tracking, case | `headings` is not `heavy` | 75 | shell |
| Framed images rule | border and shadow on section photos | `images: framed` | 98 | shell |
| `SK_PRIMITIVES_CSS` | `.sk-c2`, `.sk-c4` (columns); `.sk-flat`, `.sk-bare`, `.sk-fill` (card treatments); `.sk-r1`, `.sk-r43`, `.sk-avatar` (media); `.sk-list`, `.sk-rules`; `.sk-head`, `.sk-center`; `.btn-link` | any section on the page asks for a primitive | 963 | block |
| Dark section | swaps `--ink`, `--paper`, `--muted`, `--line`, `--surface` and `--band` inside `.bg-dark`, built from the brand's literal colours like `brandChromeCss` | `background: dark` | 323 | block |
| Hero layouts | split grid, text hero, tone bands | Hero `layout` is not `cover` | 792 | block |
| Card layouts | plain, overlay, rows, label | CardGrid uses a non-default layout or a label | 891 | block |
| Timeline | steps, milestones line, agenda rows | page has a Timeline | 955 | block |
| Pricing | plan card, highlighted plan, price list with dotted leaders | page has a Pricing | 761 | block |
| Text and image styles | bleed, overlap | `style` is not `contained` | 510 | block |
| Testimonials | quote and caption, feature, strip | page has Testimonials | 446 | block |
| Numbers layouts | plain, band | `layout` is not `boxes` | 434 | block |
| Call to action layouts | split, panel | `layout` is not `band` | 368 | block |
| Gallery layouts | mosaic, columns | `layout` is not `grid` | 324 | block |
| Team | list, names | page has a Team | 259 | block |
| Questions and answers in columns | `dl` in two columns | `layout: columns` | 161 | block |
| **Total** | | | **7,360** | |

The primitives sheet is one sheet rather than many micro-groups. Splitting it would save a few hundred bytes on some pages and complicate the emitter and the tests. Render functions request sheets on the collector, as they already do for scripts (`bag.needsHeroJs`), and `renderPageHtml` assembles the style tag after the body, so only sheets actually drawn are emitted.

### 7.3 Authoring rules for built-in sheets

1. **Order.** `renderPageHtml` (`server/services/render.ts`) writes the page's one style block. `loadSiteRenderContext` sets `themeCss` with `themeCssFromTokens` before that. At the same specificity the later rule wins, so a sheet beats only what is already in the block.

| Order | What is appended | Where it is decided |
| --- | --- | --- |
| 1 | Base theme: hosted `@font-face`, the token `:root`, a heading stack, then shape rules (heading style, framed photos) | `themeCssFromTokens`, or `THEME_CSS` when there is no brand |
| 2 | Optional shell: heart, utility bar, footer columns, header over the hero, accent banner, mega tiles, then a non-white logo pill | `shellOptionCss` (`brandChromeCss` is last inside it) |
| 3 | Carousel, video hero, match thermometer, gift picker, donation preview, rhythm (`background` of `card` or `warm`), contact details, divider and spacer, button group, prose quote, logo cloud | the page uses that feature |
| 4 | Built-in theme layer. A brand that sets a shape omits the layer's own `:root` | `emitThemeCss` |
| 5 | Hero layout (split and text), primitives, card layouts, dark section, numbers layouts, team, testimonials, timeline, call to action, gallery, text and image, questions and answers in columns, pricing | the page uses that layout or section |
| 6 | Glass step-aside | the page draws glass |
| 7 | Hero size | the hero sets a size |
| 8 | Site CSS (`customCss`) | `emitSiteCss` |
| 9 | Plugin CSS, then per-type CSS (the tint rule, then the type's CSS) | `emitPluginCss`, then `emitComponentCss` |
| 10 | Plugin glass step-aside | a plugin surface is hooked |
| 11 | Each section's own CSS, in block order | `emitSectionCss` |
| 12 | Focal-point rules, then the consent banner when the built-in banner is on | `focalCss`, then `CONSENT_CSS` |

A layout sheet therefore beats the theme layer and the base, including shape rules. Site CSS comes after the layout sheets, so an author's `.card` still beats a variant. Plugin CSS beats site CSS, type CSS beats the plugin sheet, and one section beats the type. Focal rules and the consent banner come after section CSS, so they win over a section rule of the same specificity. A higher specificity still wins from earlier in the block: `.btn:hover` is (0, 2, 0) and reads `--btn-hover`, which the accent button rule sets, so a layout rule at (0, 1, 1) does not cancel the hover.

2. **Specificity.** No selector in a primitive or variant sheet may exceed (0,1,1). Variant descendants wrap the variant class in `:where()`, for example `:where(.cards-plain) .card`. A variant then still beats the base rule (same specificity, later in the sheet), and a site author's plain `.card { … }` still beats the variant. Enforce this with a test over the new sheets.
3. **Canvas scoper.** One rule per line, with the opening brace on the selector line and no commas inside functional pseudo-classes. `scopeThemeCss` (`app/utils/theme-css.ts`) splits selectors on commas.
4. **Tokens only.** No literal colours except `#fff` over photos, and no `@keyframes` (the theme rule in `docs/11-theming.md`). Motion stays out.
5. **Stable hooks.** Class names that authors and the agent may target (listed in the design guide, PR 6) are a public contract. Renaming one is treated like a schema change: keep the old class for a release and note it in a changelog fragment (`changes/unreleased/<slug>.md`).

### 7.4 Effect on the budget

- **The cap grows honestly.** After PR 2 the page cap is about 117 KB, because the uncounted sheets get named allowances. After every family lands it is about 124 KB, plus the 25% review margin on the drafted sheets. That is the "every sheet at once" worst case, which no page can reach (a page has one hero).
- **Typical pages stay small.** A Ledger home page is about 28 KB: the shell with Manrope (about 20.5 KB), the columns footer and utility bar (2.5 KB), and primitives, hero, cards, timeline, testimonials, pricing, FAQ, call to action and logo cloud (about 5.4 KB). That is under a third of today's cap.
- **Site CSS keeps all of its 32,768 bytes.** Kit CSS, if a kit needs any, goes into the site's own `customCss` so the owner can see and edit it, with a guideline of at most 2 KB per kit and a target of zero.

### 7.5 Why not Tailwind or Bootstrap

Measured from the npm packages (Bootstrap 5.3.9, Tailwind CSS 4.3.5):

| | Bytes (minified) | Against our caps |
| --- | --- | --- |
| Bootstrap, full | 232,360 (30,812 gzip) | 2.3 times the whole page cap |
| Bootstrap, grid only | 51,789 | Half the page cap, for a grid we already have in about 400 bytes |
| Bootstrap, utilities only | 85,457 | – |
| Bootstrap, reboot | 10,211 | A second reset that fights `THEME_CSS` |
| Tailwind, baseline (preflight and theme) | 4,165 | – |
| Tailwind, seven typical sections compiled with `--minify` | 16,631 | The same sections cost about 2 KB on top of our existing shell (timeline, pricing and the dark band) |

Size is not the main reason. These are:

1. **Nobody here writes markup.** Block props carry content and choices, never colours, fonts, spacing or markup (`docs/11-theming.md`, "The idea"). People and agents restyle through CSS in four scoped tools. Utility classes give them nothing to compose, and make worse hooks: `.card` is a stable target, `rounded-2xl shadow-md p-4` is not.
2. **One build-wide sheet breaks the budget model.** Tailwind emits one sheet for every class in the build. Our model is per-feature sheets emitted on use, with exact-byte allowances and byte-identical goldens. Any markup change anywhere would shift bytes in every page and every golden.
3. **It would add a toolchain to the publish path.** Tailwind 4 brings a native scanner (Oxide) and Lightning CSS. `docs/01-principles.md`: every dependency has to earn its place.
4. **The tokens would be duplicated.** We would have to map `--ink`, `--accent` and the shape tokens into Tailwind's theme and keep two vocabularies in step.
5. **The output fights our tooling.** Tailwind 4 output uses `@layer`, `@property` and selector lists inside `:where()`, which the canvas scoper does not handle. Bootstrap's components need its JS (collapse, dropdown), which breaks the minimal-JS promise.

Our own layer costs about 7.4 KB in total, every byte is emitted only when used, and it is written in the tokens the brand, the agent and the CSS tools already share.

## 8. CSS freedom and agent guidance

### 8.1 Can the AI still restyle everything?

Yes. The plan keeps all four routes and their order:

| Scope | Tool | Reach | Limit | Position in the page's style |
| --- | --- | --- | --- | --- |
| Whole site | `edit_brand` (`customCss`), then `publish_brand` | Any selector, including the header and footer; `:root` variables (so the new shape variables too); `@font-face` from the media library; `@media`, `@supports`, `@container`, `@layer`, `@keyframes` | 32,768 bytes | After the layout sheets, glass step-aside and hero size. Focal rules and the consent banner come later |
| Every section of a type | `set_component_style` | Core and plugin types, prefixed `[data-sb-type="X"]`; new families get the marker from `withTypeCss` | 4,096 per type, 8,192 per page | After plugin CSS. The tint rule is emitted before the type's CSS |
| One plugin | `set_plugin_css` | `[data-sb-plugin]` | In the 8,192 plugin reserve | After site CSS, before per-type CSS |
| One section | `set_block_css` | `[data-sb-css=…]` | 8,192 | After plugin and type CSS. Focal rules and the consent banner follow |

This holds as long as the rules in section 7.3 hold. Shape tokens are CSS variables, so site CSS can still override any of them: for example, `:root { --radius-card: 3px }` in site CSS wins over the brand's `corners` value.

### 8.2 Guidance that pushes the agent to design

These are hints in the spirit of ADR 0005: good practice, never enforced.

- **`get_site`**, a new `good_practice.design` line (about 520 characters):
  > Design is part of the job. Before building, agree a look with the person: a site kit (list_site_kits), or brand colours, fonts and shape (edit_brand). Vary section layouts so pages do not all open with a photo hero and a grid of boxed cards. When a default does not suit the brand, change it: edit_brand customCss for the whole site, set_component_style for every section of a type, set_block_css for one section. Keep text contrast and visible focus; the publish checks still run.

  Also a small `design` state object, so the agent can tell whether the site still has the default look: `{ theme, shape, fonts, kit, site_css_bytes, types_with_css }` (about 200 characters).
- **`list_components` summary note** (`gateway.ts:405`), replaced with:
  > Summary only. Fields marked * are required. Many sections have a layout field: choose layouts that suit the brand and vary them down the page instead of repeating one look. Call list_components with detail "full" and types [...] for the guidance, a good example and the exact props_schema. To restyle, use edit_brand (site), set_component_style (every section of a type) or set_block_css (one section).
- **`build-a-site` recipe**, a new step between "list_components" and "PLAN FIRST":
  > LOOK. Read the design state in get_site. If the site still has the default look, propose one in your plan: a site kit, or colours, fonts and shape. For each page, choose section layouts that fit the content (a split or text hero for a service page, plain cards for a list of services, a band of numbers for a venue). Do not use the same section with the same layout twice in a row.
- **A new `restyle-site` recipe**: read the design state, then `list_site_kits` and `get_site_kit` (part `look`), then `edit_brand` and a preview, then `publish_brand`, then `set_component_style` for house variants, then a pass over pages to vary layouts with `edit_component`, then preview and publish.
- **Tool wording.** For `set_block_css`, add a second `useWhen`: "The default look of this one section does not fit the brief or the brand." For `set_component_style`, make `use` read "Restyle all sections of a type, or choose the layout new sections of that type start with." Both stay under the 2,048-character description limit checked in `tests/agent-mcp.test.ts`.
- **Block guides.** Each family's `fields` text names its layouts and when to use each. Its `avoidWhen` says not to repeat the same layout in adjacent sections.
- **A `sitebuilder://guide/design` resource** (about 3,500 characters): what each shape token does, one line per layout, the stable class hooks per section type, the CSS limits, the specificity advice (prefer `set_component_style` for a type; keep site selectors simple), and the accessibility rules (contrast, focus, no motion).

### 8.3 Context cost

Static load: guides grow by about 5,500 characters (about 1,800 tokens) against 15,344 characters of headroom; server instructions are unchanged; `get_site` grows by about 720 characters inside its 10,000-token allocation. Tool results: the `list_components` summary grows by about 1,000 characters for four new types and the new layout fields, and the full detail by about 8,000–10,000. Both are fetched per call, not part of the 128k load. `tests/agent-mcp.test.ts` keeps enforcing the budgets.

## 9. Additions, one by one

**Definition of done for every section PR**, from the LogoCloud precedent (#221):

- `shared/blocks/library.ts` (a new block sets `tier: 'core'`; `starter` is only for a block whose sample belongs on the all-blocks golden), the case in `server/services/render.ts`, and the sheet in `shared/theme-css.ts` with its exact-byte allowance in `shared/css/limits.ts`.
- Canvas scoping in `app/utils/theme-css.ts` and `RenderedPage.vue`, field labels in `fields.ts`, aliases and repair in `shared/page-compose.ts`, `NEW_LIBRARY_BLOCKS` and the seed `ALL`, `GLASS_HOOKS` where hookable.
- `docs/03-block-model.md`, the budget paragraph in `docs/11-theming.md`, and a fragment `changes/unreleased/<slug>.md`.
- Tests: blocks, render, theme budget (exact bytes), theme scope, sections golden (default fixtures unchanged; a new block sets `tier: 'core'`, and `starter` is only for a block whose sample belongs on the all-blocks golden; a new golden per non-default layout), an e2e spec (add, change layout, undo), the a11y spec on both themes, and a `tests/<family>.test.ts`.

Unless stated otherwise, every section addition has these properties:

- **Ops:** `add_component`, `edit_component` and `create_pages`, validated by Zod.
- **Undo:** `draft`.
- **JS:** none.
- **Versioning:** new props are optional at version 1, and an absent prop renders today's output.

### A. Honest budget accounting (PR 2)

- **Purpose:** every built-in byte has a named cap before anything new is added.
- **Change:**
  - Add `THEME_LAYER_CSS_MAX_BYTES`, equal to the largest theme layer (10,650).
  - Move `HERO_VIDEO_CSS` and `HERO_SIZE_CSS` into the block allowance (+2,634).
  - Add `CONSENT_CSS` (916), the brand chrome rules (about 110) and a hosted-font reserve (982 plus the heading rule) to a new `CHROME_CSS_MAX_BYTES`.
  - Add a 1,024-byte focal reserve (about 25 photos).
  - `STYLE_MAX_BYTES` stays the sum of the caps.
- **Tests:** `tests/theme-budget.test.ts` adds the new sheets and asserts each exact size. A worst-case render test for the showcase theme.
- **Docs:** the arithmetic in `docs/11-theming.md`.
- **No page output changes. Size:** S.

### B. Brand shape tokens (PR 3)

- **Purpose:** shape becomes brand.
- **Props:** `brand.shape?: { corners, controls, shadow, density, scale, headings, images }`, enums as in section 3.2, each with today's value as the default.
- **Ops and validation:** `edit_brand` (draft) and `publish_brand` (snapshot). `brandDocSchema` validates the shape. Contrast warnings are unaffected.
- **CSS:** `rootBlock(tokens, shape)` writes the values. `themeCssFromTokens` appends the `headings` and `images` rules only when they are not the default (75 and 98 bytes, shell). The showcase `:root` block is dropped when a shape is set.
- **GUI:** a "Shape" fieldset in Brand and Design with a live canvas.
- **Accessibility:** the `caps` headings value keeps real text (CSS `text-transform` only), and `scale: display` is clamped so headings reflow at 320 px.
- **Tests:** default output byte-identical; every value's variables; showcase precedence; e2e brand publish and undo.
- **Size:** M.

### C. Hosted fonts (PR 4)

- **Purpose:** distinct type pairings.
- **Change:** add three families to `assets/fonts` with their OFL texts and `HOSTED_FONTS` entries, and cap hosted fonts at three.
- **CSS:** about 150 bytes of `@font-face` per weight, inside the reserve from PR 2.
- **Accessibility:** body text keeps Atkinson Hyperlegible or Inter as a choice. Atkinson Hyperlegible stays the recommended body face for charities.
- **Tests:** `hostedFontFaceCss` output, files present, licences present, schema limit.
- **Size:** S.

### D. Hero layouts (PR 5)

- **Purpose:** openings that are not a full-bleed photo.
- **Props:**
  - `layout?: 'cover' | 'split' | 'text'`.
  - `eyebrow?: text(40)`.
  - `secondary?: linkRef`.
  - `image` becomes optional when `layout` is `text` (superRefine).
  - `tone` now sets the band in split and text: `primary` is paper, `neutral` is band, `accent` is accent with accent ink.
- **CSS:** 792 bytes (draft), on use.
- **Interaction:** an over-hero header renders solid above split and text heroes (no reserve), and the inspector hides `image` for `text`, as it already does by mode (`visibleFieldsForBlock`).
- **Accessibility:** the heading stays the page's `h1`. Accent bands use the accent and accent-ink pair the brand checker already tests, and the band and ink pair is added to it. The split photo keeps its alt text, and is eager with `fetchpriority` when it is first.
- **Tests:** goldens for split and text in each tone; cover output unchanged; Lighthouse LCP on a split hero.
- **Size:** M.

### E. Design guidance for the agent (PR 6)

- **Purpose:** the agent designs by default (section 8.2).
- **Ops:** read only. The `get_site` fields, the `list_components` note, the recipes, the tool wording and the design resource.
- **Undo:** not applicable.
- **Tests:** `tests/agent-mcp.test.ts` budgets and description limits; a snapshot of the new `get_site` keys.
- **Follow-ups:** each later section PR adds its own line to the design resource.
- **Size:** S.

### F. Shared primitives, first used by card layouts (PR 7)

- **Purpose:** one small shared layer, plus the most-used variant set.
- **Props (CardGrid):**
  - `layout?: 'cards' | 'plain' | 'overlay' | 'rows'`.
  - `columns?: '2' | '3' | '4'`.
  - On each card, `label?: text(40)` (a date or category).
  - `overlay` requires an image on every card (superRefine).
- **CSS:** primitives 963 bytes plus card layouts 891 bytes, each on use.
- **Glass:** the hook stays `.card`.
- **Accessibility:** overlay text sits on a fixed ink scrim (at least 75% at the text) so contrast holds whatever the photo. Labels are text, not colour alone.
- **Tests:** the specificity test from section 7.3 lands here, with goldens per layout and column count.
- **Docs:** remove the stale "a Tailwind theme" line from `docs/06-setup-wizard.md`.
- **Size:** M.

### G. Dark section background (PR 8)

- **Props:** `sectionBackground` gains `dark`, so every section that takes `background` gets it.
- **CSS:** 323 bytes, generated with the brand's literal ink and paper (like `brandChromeCss`), so `THEME_CSS` and the goldens are untouched.
- **Accessibility:** inverting ink and paper keeps the tested pair. Links inherit the text colour. Buttons keep accent and accent ink. The brand checker adds the muted-on-dark pair.
- **Tests:** contrast cases, a golden, axe on a dark section in both themes.
- **Size:** S.

### H. Numbers layouts (PR 9)

- **Props:** `layout?: 'boxes' | 'plain' | 'band'`.
- **CSS:** 434 bytes.
- **Accessibility:** values and labels stay in reading order, and `band` uses accent and accent ink.
- **Size:** S.

### I. Testimonials (PR 10, new core)

- **Purpose:** social proof with names and faces.
- **Props:**
  - `heading?`.
  - `layout: 'cards' | 'feature' | 'strip'` (default `cards`).
  - `items: { quote: text(400) required, name: text(60) required, role?: text(80), photo?: imageRef (320×320 slot) }[]`, from 1 to 9.
  - `feature` takes exactly one item (superRefine message: "Feature shows one quote; use cards for more").
- **Markup:** `figure > blockquote + figcaption` inside `ul.cards`.
- **CSS:** 446 bytes plus the avatar primitive.
- **Glass:** card hook.
- **AI guide:** real quotes only, with permission; never invent a quote or a name.
- **Accessibility:** the quote is in `blockquote` and the person in `figcaption`. Photo alt text defaults from the name ("Portrait of …") but can be edited.
- **Size:** M.

### J. Team (PR 11, new core)

- **Props:**
  - `heading?`, `intro?`.
  - `layout: 'grid' | 'list' | 'names'`.
  - `people: { name required, role?, photo? (640×640), bio?: text(280), link? }[]`, from 1 to 24.
  - `names` ignores photos and bios.
- **CSS:** 259 bytes plus the `sk-r1`, `sk-avatar` and `sk-list` primitives.
- **AI guide:** only real people the person named.
- **Accessibility:** a list of people, with names in headings for `grid` and `list`.
- **Size:** M.

### K. Timeline (PR 12, new core)

- **Props:**
  - `heading?`.
  - `layout: 'steps' | 'milestones' | 'agenda'`.
  - `items: { when?: text(40), title: text(80) required, text?: text(280), link? }[]`, from 2 to 12, or up to 24 for `agenda`.
- **Markup:** `ol`. In `steps` the number is rendered in markup with `aria-hidden="true"`, because the list already announces position and a CSS counter in `::before` is read twice by some screen readers.
- **CSS:** 955 bytes.
- **Size:** M.

### L. Pricing (PR 13, new core)

- **Props:**
  - `heading?`, `intro?`.
  - `layout: 'plans' | 'list'`.
  - `items: { name required, price: text(24) required, period?: text(24), note?: text(160), features?: text(80)[] (≤ 8), cta?: linkRef, highlight?: boolean, tag?: text(24) }[]`.
  - `plans` takes up to 4 items, with at most one highlighted. `list` takes up to 24.
- **Prices are text** ("From £120", "£49 a month"), so there is no currency logic and no money data source.
- **CSS:** 761 bytes. It reuses the `.tiers` grid and `.tier` card.
- **AI guide:** only prices the person gave, worded as given, including VAT wording.
- **Accessibility:** plans are list items with `h3` names, and a highlight is carried by its `tag` text, not colour alone. Dotted leaders are decorative pseudo-elements.
- **Size:** M.

### M. Gallery layouts (PR 14)

- **Props:** `layout?: 'grid' | 'mosaic' | 'columns'`.
- **Rendering:** `mosaic` keeps square crops, with the first image spanning two by two. `columns` passes no slot to `pictureVNode`, so photos keep their natural aspect, with `sizes` set for the column width.
- **CSS:** 324 bytes.
- **Size:** S.

### N. Call to action layouts (PR 15)

- **Props:** `layout?: 'band' | 'split' | 'panel'`.
- **CSS:** 368 bytes.
- **Accessibility:** the button keeps its 48 px target, and the heading level is unchanged.
- **Size:** S.

### O. Text and image styles (PR 16)

- **Props:** `style?: 'contained' | 'bleed' | 'overlap'`.
- **CSS:** 510 bytes.
- **Rendering:** `bleed` adds a section class with `overflow-x: clip`, so the full-viewport photo never causes horizontal scroll.
- **Accessibility:** the overlap card uses surface and ink.
- **Size:** S.

### P. Questions and answers in columns (PR 17)

- **Props:** `layout?: 'accordion' | 'columns'`.
- **Markup:** `columns` renders a `dl` with every answer visible.
- **CSS:** 161 bytes.
- **Size:** S.

### Q. Layout picker in the inspector (PR 18)

- **Purpose:** GUI parity that is pleasant to use.
- **Change:** enum fields named `layout` or `style` render as a segmented control with small schematic SVGs instead of a plain select, using the same value and the same edit op.
- **Undo:** `draft`.
- **Accessibility:** a radio group with visible labels.
- **Size:** M.

### R. Core Add-panel groups (PR 19)

- **Change:** `blockCatalog()` passes `group` for core blocks. The heading order stays `CORE_GROUPS` first, then the rest from A to Z.
- **Use:** an optional "People and proof" group for Testimonials, Team, Quote and LogoCloud.
- **Size:** S.

### S. Site kit format, with Riverside and Lumenvale ported (PR 20)

See section 10.

- **Port:** both seeds become kit data, and a test asserts the ported sites render byte-identical pages to today's seeds.
- **Size:** M to L.

### T. Kit read ops and the restyle recipe (PR 21)

- **Ops:** `list_site_kits` (summary: key, label, summary, preview, fonts, shape) and `get_site_kit { key, part: 'look' | 'pages' }`, both read-only. `get_site_kit` returns ready-to-send payloads for `edit_brand`, `set_component_style` and `create_pages`.
- **Recipe:** `restyle-site`.
- **GUI:** Brand and Design gets "Start from a kit", which loads the look into the brand draft (draft undo) and offers per-type defaults (snapshot undo). New page gets "From a kit page".
- **Size:** M.

### U. Create a site from a kit (PR 22)

- **Ops:** `create_site` gains `kit?` and `content?: boolean` (default true). It remains operator-only and `exempt`: the new site itself is what gets created.
- **Implementation:** `provisionFromKit` replaces `provisionFromTemplate`. `riverside` and `lumenvale` stay as aliases.
- **GUI:** a kit picker with previews in Settings › Sites › New site. On a single-site install, the setup wizard's first step offers a kit (`docs/06-setup-wizard.md`).
- **CLI:** `scripts/site.ts --kit`.
- **Size:** M.

### V. The four kits (PRs 23–26)

- **Contents of each PR:** the kit data, its photos and credits, and house variants. The published-site quality job reads `SITE_KITS` and each kit's pages. Do not add URLs to `lighthouserc.cjs` or the a11y spec.
- **Gates:** Lighthouse at least 0.95 on mobile, and no serious or critical axe findings.
- **Size:** M each.

### W. Sample-content check (PR 27)

- **Check:** a non-blocking publish check, "This page still has sample text from the kit", raised when a section's props still equal the kit's starter props (compared by hash).
- **Override:** the existing `overrideReason`.
- **Size:** S.

### X. Supersede the testimonials and team plugins (PR 28)

- **Change:** the manifests' `describe` and the repository listing say "Superseded by the core Testimonials (Team) section".
- **Compatibility:** existing sections keep rendering.
- **Recipe:** `convert-plugin-section` reads the plugin props, adds the core section with mapped props, then removes the old one, all in one draft change.
- **Size:** S.

### Y. Enum class binding for plugin templates (PR 29)

- **Change:** allow `class="literal-{{field}}"` only when `field` is an enum whose every option matches `CLASS_ID`, checked at manifest time in `shared/plugins/template.ts`.
- **Effect:** plugins can then offer N-way layouts.
- **Size:** S to M.

### Z. Decompose the showcase layer (PR 30)

- **Change:** express `showcase` as a shape preset plus per-type defaults, keeping only rules that are truly theme-specific. The target is under 4 KB.
- **Constraint:** Riverside, and later Haven, pages must keep their Lighthouse and axe scores, and the visual change is reviewed with screenshots.
- **Size:** L.

## 10. Site kits: how templates are defined and applied

### 10.1 Format

The format is plain data, with no functions, in `shared/kits/`: `schema.ts` (`siteKitSchema`), one file per kit and `index.ts` (`SITE_KITS`).

```ts
{
  key: 'ledger', version: 1, label: 'Ledger',
  summary: 'Calm and precise, for accountants, solicitors and clinics.',
  look: {
    brand: { tokens, fonts, shape, theme: 'default', menuStyle: 'simple', customCss: '' },
    header: { style: 'simple', appearance: 'light', utility: [...], cta: {...} },
    footer: { layout: 'columns', appearance: 'light' },
    defaults: { Hero: { layout: 'split' }, CardGrid: { layout: 'plain', columns: '3' }, FAQ: { layout: 'columns' } },
  },
  content: {
    media: [{ key: 'office', file: 'kits/ledger/office.webp', alt: '…', credit: '…' }],
    menus: { main: [{ label: 'Services', page: 'services' }] },
    pageTypes: [],
    pages: [{ key: 'home', path: '/', title: 'Home', pageType: 'home', seo: {…}, sections: [{ type: 'Hero', props: { layout: 'split', image: { media: '@office', alt: '…' }, … } }] }],
  },
}
```

### 10.2 Validation (one test per kit)

The kit parses with `siteKitSchema`. Every page passes `validatePageDoc` against the registry, so a kit cannot drift from a block schema. The brand passes `brandDocSchema` with no contrast warnings. Header and footer pass the site-part schemas. Every page renders through `renderPageHtml` under the cap, and the a11y and Lighthouse jobs cover each kit's demo pages. Those jobs read the page list from the kit. A new kit does not edit the workflow.

### 10.3 Applying a kit

- **New site.** `create_site { kit }` (PR 22) runs `applyKit` with the same services the ops call: brand draft and publish, site parts, `saveComponentSettings`, page types, `create_pages` and publish. Like today's `create_site`, it is exempt from undo, because removing the site is the undo.
- **Existing site.** There is no composite write op. A single op touching brand, site parts, per-type settings, page types and pages would need a multi-entity undo that the change log does not model (ADR 0029 rows are a content change, or a snapshot of exactly the touched entity). Instead `get_site_kit` returns payloads for the existing ops, and each step keeps its own undo: brand is draft, then snapshot on publish; per-type defaults are snapshot; pages are draft. The agent batches pages with `create_pages` as it already does.
- **Switching kits later.** This changes the look only. Brand and house variants change, and existing sections keep their layouts because those are content. "Re-lay out these pages" is an ordinary agent pass with `edit_component`.

### 10.4 Starter content and photos

Each kit ships five or six pages of short, plainly generic copy (no invented statistics, people or quotes; testimonials are marked "Sample quote"). Each kit ships six to eight WebP photos of at most 120 KB each, credited like `scripts/demo-media/ATTRIBUTION.md`. Kits share photos where they can, and abstract slots use generated SVG art as Lumenvale does. That is about 3 MB in the repository for all four. The sample-content check (PR 27) keeps starter text from going live unnoticed.

## 11. Pull requests, in order

One change each, smallest dependencies first. ★ marks the first five.

| # | PR | Size | Depends on | Unlocks |
| --- | --- | --- | --- | --- |
| ★ 1 | Allow Contact details on the starter page types (`seed-data.ts` `ALL`, `NEW_LIBRARY_BLOCKS`) | S | – | Contact pages in all four |
| ★ 2 | Count every built-in style sheet in the budget (A) | S | – | Honest headroom for everything after |
| ★ 3 | Brand shape tokens (B) | M | 2 | All four: corners, shadow, density, scale, headings, images |
| ★ 4 | Three more hosted fonts (C) | S | 2 | Ledger, Atelier, Gather type pairings |
| ★ 5 | Hero layouts: split and text (D) | M | 2 | Ledger, Atelier, Gather openings; Haven inner pages |
| 6 | Design guidance for the agent (E) | S | 3, 5 | Agent uses tokens, layouts and CSS on every kit |
| 7 | Shared primitives, first used by card layouts (F) | M | 2 | All four |
| 8 | Dark section background (G) | S | 2 | Atelier, Gather |
| 9 | Numbers layouts (H) | S | 7 | Haven, Ledger, Gather |
| 10 | Testimonials section (I) | M | 7 | All four |
| 11 | Team section (J) | M | 7 | Haven, Ledger, Atelier |
| 12 | Timeline section (K) | M | 7 | Haven, Ledger, Gather, Atelier |
| 13 | Pricing section (L) | M | 7 | Ledger, Gather |
| 14 | Gallery layouts (M) | S | 7 | Atelier, Gather, Haven |
| 15 | Call to action layouts (N) | S | 7 | Ledger, Atelier, Haven |
| 16 | Text and image styles (O) | S | 7 | Atelier, Haven |
| 17 | Questions and answers in columns (P) | S | – | Ledger, Gather, Haven |
| 18 | Layout picker in the inspector (Q) | M | 5 | Editor comfort for every layout |
| 19 | Core sections can name an Add-panel group (R) | S | – | A tidier palette |
| 20 | Site kit format; Riverside and Lumenvale ported byte-identical (S) | M–L | – (can run alongside 3–19) | Every kit |
| 21 | Kit read ops and the restyle recipe (T) | M | 20 | Kits on existing sites |
| 22 | Create a site from a kit (U) | M | 20 | Kits on new sites |
| 23 | Haven kit | M | 3, 5, 7, 9–12, 14–17, 20 | Haven |
| 24 | Ledger kit | M | 3–5, 7, 10–13, 15, 17, 20 | Ledger |
| 25 | Atelier kit | M | 3–5, 7, 8, 10–12, 14–16, 20 | Atelier |
| 26 | Gather kit | M | 3–5, 7–10, 12–14, 17, 20 | Gather |
| 27 | Sample-content check (W) | S | 20 | Safe kit starts |
| 28 | Testimonials and team plugins marked superseded, with a conversion recipe (X) | S | 10, 11 | One way to do each |
| 29 | Enum class binding for plugin templates (Y) | S–M | – | Vertical plugins with layouts |
| 30 | Decompose the showcase layer (Z) | L | 3, 7–16 | A lighter Riverside and Haven |

Each section PR also updates its block guide and adds its line to the design resource from PR 6.

## 12. Risks

- **Cap growth.** The page cap rises to about 117 KB with honest accounting and about 124 KB with every family. Typical pages stay under 30 KB, and each sheet keeps an exact, tested allowance.
- **Variant sprawl.** Three or four layouts per family at most. Each layout is one CSS block and one golden, and a new layout needs a kit that uses it.
- **Specificity fights with author CSS.** Handled by the `:where()` rule and its test (section 7.3).
- **Over-hero header with non-photo heroes.** The renderer must switch the header to solid, which needs a dedicated e2e check (`header-over-hero-cls.spec.ts`).
- **Sample content going live.** The sample-content check, plus draft-first application.
- **Two ways to show testimonials during the transition.** The plugins are marked superseded, and a conversion recipe is provided.
- **Showcase and shape tokens overlapping.** Brand shape wins (the showcase `:root` block is dropped when a shape is set), with a test.
- **Photo licensing for kits.** See the open questions.
- **CI time.** Four kits add Lighthouse and axe runs, so run kit pages on a schedule if PR CI becomes slow.
- **Full `list_components` output.** It grows by about 8–10 KB of characters. Inlining the rich-text schema once (`$defs`) would win back more than that, and is a candidate follow-up.

## 13. Open questions for Spencer

1. **Budget.** Raise the caps to honest numbers (recommended), or keep 100,349 and shrink the site CSS cap instead (breaking for existing sites)?
2. **Pricing in core.** It is the one family aimed at businesses rather than charities. Is that in scope?
3. **Superseding plugins.** May core Testimonials and Team supersede the official plugins, with Riverside's content converted in the Haven kit?
4. **Fonts.** Are Fraunces, Manrope and Space Grotesk acceptable as the new hosted families (OFL, 13–18 KB per weight)?
5. **Kit photos.** Unsplash-licensed and credited, as Riverside does today; generated art only; or commissioned?
6. **Kits on existing sites.** Ship look-only application on existing sites in the first wave (PR 21), or creation-only first (PR 22)?
7. **Names.** Haven, Ledger, Atelier, Gather?

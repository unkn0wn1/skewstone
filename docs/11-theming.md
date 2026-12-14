# Theming

**Draft.** How the look of a whole site can change without touching its content.

## The idea

Pages are stored as structured JSON blocks: content and choices (`tone: "primary"`, `layout: "split"`), never colours, fonts, spacing or markup. See [03-block-model.md](03-block-model.md).

So the look of the site lives entirely in the **theme**:

- **Design tokens:** colours, fonts, type scale, spacing, radius, shadows, motion (the brand pack from the [setup wizard](06-setup-wizard.md) feeds these).
- **Block renderers:** the Vue component for each block type, which decides the markup and layout.

Change the active theme, rebuild the static output, purge Cloudflare, and the whole site has a new look with the same content, URLs and SEO.

```mermaid
flowchart LR
  Content[("Pages as JSON blocks<br/>(no styling)")] --> Gen["Static generator"]
  Theme["Active theme<br/>tokens + block renderers"] --> Gen
  Gen --> Release["New release folder"] --> Nginx["nginx"] --> CF["Cloudflare<br/>(full purge)"]
```

## Two levels

1. **Token-only themes:** same block renderers, different tokens. Cheap to make, safe, and the brand wizard can produce them. Good for colour and type changes.
2. **Full themes:** their own block renderers as well as tokens, for a genuinely different design. More work, and code, so they go through developer review.

A theme is a Nuxt layer that provides tokens and can override block renderers. Core themes ship with core; an organisation's own themes live in its `site/themes/` folder ([ADR 0006](decisions/0006-site-layer.md)). Switching theme recompiles the render bundle and re-renders the whole site ([ADR 0004](decisions/0004-incremental-publish.md)).

## Uses

- **Demos:** show two or three versions of the same site, from the same content, to let people pick a favourite (the first pilot plan in [09-roadmap.md](09-roadmap.md)).
- **Redesigns:** build and preview a new theme against the live content, then switch in one publish, with rollback to the previous release.
- **Seasonal or campaign looks:** later, perhaps.

## Previewing a theme

- Preview any page (or the whole site, on a preview hostname) with a non-active theme, using the normal desktop, tablet and mobile toolbar.
- Switching the live theme is an admin action that goes through approval like any other publish, triggers a full rebuild and a full Cloudflare purge.

## Caveats

- **Every theme must cover every block** in the library, or declare a fallback (usually the default theme's renderer, styled with its own tokens). The build should fail, or warn loudly, if a block has no renderer.
- **Block props are shared across themes.** A theme cannot require props other themes do not have. If a theme needs a new option, it becomes part of the block schema with a sensible default.
- **Image slot sizes may differ between themes** (a tall hero in one, a wide one in another). Required crops then need re-approving for the new theme. The crop data model keys crops by slot size so both can coexist.
- **Speed and accessibility** checks apply to every theme, not just the default one.
- **Full rebuild** on switch, so larger sites take longer to publish.

## Decided

- A theme is a Nuxt layer: in core, or in the site's own `site/themes/` ([ADR 0006](decisions/0006-site-layer.md)).
- The builder UI always uses its own neutral look; only the canvas and previews use the site theme ([ADR 0008](decisions/0008-editor-shape.md)).
- One theme per site in v1.
- Header and footer can be light or dark. A dark one uses the optional dark-background logo from the brand pack, or a CSS filter fallback. The published default bundle id is `theme-default-5`.

## Public default theme

The public look is one style sheet in `shared/theme-css.ts`. Brand colours are the ten inputs below. `themeCssFromTokens` replaces the whole `:root` block, so derived values follow the brand. Rules use `var()` and `color-mix`. Filled buttons (`.btn`, `.cta-btn`) use `--accent` with `--accent-ink` text, and the hover fill is `--accent-strong`. `--decor` and `--highlight` are decoration: the quote rule, the selected-tier shadow, focus rings, the footer gold line, and the warm donate and call-to-action bands. They are not fills behind light text. `--accent-ink` is the text colour on `--accent`, `--urgent` and `--celebrate`. The Donate button does not pulse, and the theme sheets contain no `@keyframes`.

### Brand inputs

| Token | Property | Default | Where it is used |
| --- | --- | --- | --- |
| `ink` | `--ink` | `#1f1b16` | Body text, dark header and footer, hero scrim, dark footer gradient |
| `paper` | `--paper` | `#fffaf3` | Page background, light text on dark surfaces, the solid over-hero bar |
| `muted` | `--muted` | `#5c564e` | Navigation, ledes, secondary labels, the simple footer |
| `accent` | `--accent` | `#b5471d` | Links and filled buttons, the accent banner, progress, focus outlines |
| `accentInk` | `--accent-ink` | `#fffaf3` | Text on filled accent, urgent and celebrate banners |
| `line` | `--line` | `#e6dccf` | Borders and the header rule |
| `band` | `--band` | `#f3ebe1` | Info banner, embed band, neutral match banner |
| `urgent` | `--urgent` | `#8b1e1e` | Urgent banner fill |
| `celebrate` | `--celebrate` | `#2e5a3c` | Celebrate banner fill |
| `highlight` | `--highlight` | `#f3b53f` | Footer rule and tag, focus rings, donate-box border, warm bands |

### Hosted fonts

The brand pack's `fonts.hosted` turns on self-hosted families from a short curated list (`shared/fonts.ts`): `source-serif-4` (serif), `inter` and `atkinson-hyperlegible` (sans). All three may be on. More than two is a warning (the first page is slower), not a block. Each is the Latin subset in regular and bold, WOFF2, under the SIL Open Font License (files and licences in `assets/fonts`). The theme CSS gets `@font-face` rules with `font-display: swap` pointing at `/fonts/<file>`, every release that uses them gets the files in `/fonts/`, and the builder serves the same files for previews. Nothing loads from a third party, so `font-src 'self'` is enough. Name the family in `fonts.body` or `fonts.heading` (each font's `stack` is a ready value with fallbacks), for example `{ "heading": "\"Source Serif 4\", Georgia, serif", "hosted": ["source-serif-4"] }`. Without `hosted`, nothing changes. Site-wide custom CSS may also load an uploaded WOFF2 with `@font-face` when every `src` is `/media/med_<id>.woff2`. Section CSS cannot.

### Derived properties

| Property | Value | Where it is used |
| --- | --- | --- |
| `--surface` | `color-mix` of `--paper` 25% with white | Site-title pill, cards, secondary buttons, footer logo chip |
| `--accent-strong` | `--accent` mixed 82% toward black | Filled-button hover, eyebrows, accent gradients |
| `--decor` | `--accent` mixed 45% with `--highlight` | Quote border and the selected-tier shadow |
| `--radius-pill` | `999px` | Buttons, site title, progress, carousel controls |
| `--radius-card` | `20px` | Cards, donate box, embed box |
| `--radius-tile` | `14px` | Tiers, stat tiles, FAQ items |
| `--radius-media` | `12px` | Photos in split, figure, gallery and before-and-after |
| `--shadow-card` | ink at 10% | Cards and the site-title pill |
| `--shadow-raised` | ink at 12% | Buttons sitting on an accent band |
| `--shadow-selected` | decor at 18% | Tier hover and focus |
| `--fs-body`, `--lh-body` | `17px`, `1.6` | Body copy and prose |
| `--fs-display` | `clamp(28px, 6.2vw, 52px)` | Hero heading |
| `--fs-h2` | `clamp(26px, 7vw, 42px)` | Section headings and quotes |
| `--fs-h3` | `clamp(20px, 4.5vw, 28px)` | Prose headings, between body and the section heading |
| `--fs-big` | `clamp(44px, 13vw, 72px)` | Match thermometer total |
| `--fs-stat` | `clamp(19px, 5.6vw, 26px)` | Stat values |
| `--fs-eyebrow` | `13px` | Eyebrows |
| `--section-y` | `clamp(48px, 6vw, 72px)` | Section, call-to-action and donate padding |

`--max` (`70rem`) and `--space` (`1.25rem`) set the column width and the page inset.

### Shape

`brand.shape` is optional. When it is absent, the values above are what the page gets and the CSS is unchanged. Each field you set uses the first value as its default, so a partial object fills in today's look for the rest. People edit it on Brand and Design. An agent edits it with `edit_brand` and publishes it with `publish_brand`; both are undone with the brand. `get_site` reports that draft as `design` (theme, shape, fonts, the size of site CSS, and which section types have CSS on the Sections screen). `sitebuilder://guide/design` is the short version of this page for an agent: the same tokens, the same layouts, the same limits.

| Field | Values (today first) | What it sets |
| --- | --- | --- |
| `corners` | `soft`, `none`, `subtle`, `round` | `--radius-card`, `--radius-tile`, `--radius-media` (20/14/12, 0, 6/4/4, 28/20/18) |
| `controls` | `pill`, `rounded`, `square` | `--radius-pill` (999px, 10px, 0) on buttons, menu items and progress |
| `shadow` | `soft`, `none`, `lifted` | `--shadow-card` and `--shadow-raised`. `none` leaves the hairline border the cards already have |
| `density` | `regular`, `compact`, `airy` | `--section-y`: today's clamp, about 32–52px, about 64–128px |
| `scale` | `regular`, `calm`, `bold`, `display` | `--fs-display`, `--fs-h2`, `--fs-h3`, `--fs-big`. `display` uses a clamp whose floor still fits a heading in the column at 320px |
| `headings` | `heavy`, `regular`, `light`, `caps` | One rule after the theme, only when it is not `heavy`. `caps` is `text-transform: uppercase`; the stored words stay as written |
| `images` | `plain`, `framed` | One rule after the theme, only when `framed`: an 8px `--surface` border and `--shadow-card` on split, figure, gallery and before-and-after photos |

The first five fields only change values inside the `:root` block the theme already replaces. The heading rule and the framed-photo rule are appended only when they differ from today. When `shape` is set, the showcase layer's own `:root` block is left out, so the brand's radii, shadow, spacing and type win. The rest of that layer stays. Site CSS still comes later, so `:root { --radius-card: 3px }` in site CSS overrides the brand.

### Heroes

Hero `mode` is one of four values: `image` (one photo), `video` (one clip), `image-carousel` or `video-carousel`. VideoHero stays a single muted looping clip with a poster. Several clips belong on Hero.

Carousel rules live in `HERO_CAROUSEL_CSS`. They are appended only when a Hero is in a carousel mode and has at least two slides. The same check emits `<script src="/hero.js" defer>`, and the release writes `/hero.js` only when a published page references it. Without that script the first slide stays visible and the controls stay hidden. The script attaches a video source only on the active slide, and only when the viewport is at least 641px wide and the reader has not asked for reduced motion. CSS hides `.hero-video` in both of those cases as well.

`layout` is `cover` (the default, the full-bleed photo), `split` (the heading beside the photo) or `text` (no photo). `HERO_LAYOUT_CSS` is appended only when a Hero on the page uses `split` or `text`, and it follows the theme layer. A cover page does not receive it, and a cover hero keeps the class `hero`, so existing pages stay byte-identical. Split and text use `hero-open` and do not use the class `hero`, so the see-through header (which looks for that class) stays solid above them. The heading remains the page `h1`. On split and text, `tone` `primary` is the page background, `neutral` is the warm band and `accent` is the accent colour with its text colour. The sheet comes after the theme layer so that text stays the accent's own ink when a theme recolours `.eyebrow`. The photo on a split hero is eager and preloaded when the hero is first; a text hero preloads nothing.

### Cards

CardGrid `layout` is `cards` (the boxed grid, and the default), `plain` (no boxes), `overlay` (the words sit on the photo) or `rows` (a list). `columns` is `2`, `3` or `4`. Left out, or `3`, the grid is one column, then two from 700px, then three from 1024px. Rows stay one column. `SK_PRIMITIVES_CSS` is appended only when a section uses a primitive (plain and rows cards, a 2-column or 4-column grid, or an overlay link). `CARD_LAYOUT_CSS` is appended only when a CardGrid uses plain, overlay, rows or a label. Both follow the theme layer. A page of boxed cards with no label does not receive them, so existing pages stay byte-identical. Overlay text is white on an ink scrim of at least 75 percent, so the contrast holds on any photo. The glass hook stays the `card` class.

### Dark sections

`background` on a section that takes it may be `dark`, as well as `card` or `warm`. Left unset, the section is unchanged. `darkSectionCss` is appended only when a section on the page uses `dark`, and it follows the theme layer, after the card-layout sheet. It rewrites `--ink`, `--paper`, `--muted`, `--line`, `--surface` and `--band` inside `.bg-dark` from the brand's own colours, so `THEME_CSS` stays as it is. Ink and paper trade places, which keeps the body-text pair the brand checker already tests. Muted, line and band trade the same way. The card colour sits halfway from the dark background to the flipped line. Links inside the section inherit the text colour. A primary button keeps the accent and its text colour. The brand checker also warns when that flipped muted colour is too faint on the dark background.

### Numbers

Stats `layout` is `boxes` (the tiles, and the default), `plain` (large numbers with a rule between them and no boxes) or `band` (the section is the accent colour, and the numbers are the accent text colour). Plain and band share the class `stats-open`, and also take `stats-plain` or `stats-band`. `STATS_LAYOUT_CSS` is 919 bytes and is appended only when a Stats section uses `plain` or `band`. The shared rules are written once against `stats-open`. The rule colour is `--stats-rule`, set to the line colour, and `stats-band` overrides it, so the narrow-screen block is written once. It follows the theme layer, after the dark-section sheet. A page of boxed numbers does not receive it, so existing pages stay byte-identical. The value is read before its label. `.sk-flat` cannot clear the tiles, because `.stats > div` is more specific, so this sheet clears them. The glass hook stays the `stats` class.

### Team

Team `layout` is `grid` (photos, names, roles and short bios, and the default), `list` (a directory) or `names` (names and roles only). `TEAM_CSS` is appended whenever a page has a Team, and it follows the theme layer, after the numbers-layout sheet and before the site CSS. Square photos, round portraits and the single column are `SK_PRIMITIVES_CSS` (`.sk-r1`, `.sk-avatar`, `.sk-list`). Photos and bios on `names` stay stored and are not drawn. Grid and list put each name in a heading. Names does not. The sheet is not a glass hook.

### Testimonials

Testimonials `layout` is `cards` (a grid, and the default), `feature` (one large quote) or `strip` (a wrapping row). `TESTIMONIALS_CSS` is 783 bytes and is appended only when a page has a Testimonials section. It follows the theme layer, after the team sheet, so a theme rule at the same specificity does not paint over it. A page without the section does not receive it. Each quote is a `figure` with a `blockquote` and a `figcaption`, inside `ul.cards`. A photo uses the shared `.sk-avatar` primitive, and that primitive sheet is appended only when a quote has a photo. Feature takes exactly one quote. The glass hook is the `card` class. The official testimonials plugin stays a separate section (`testimonials/Testimonials`) and is not restyled by this sheet.

### Timeline

Timeline `layout` is `steps` (numbered, and the default), `milestones` (a line of dates) or `agenda` (programme rows). The markup is an `ol` with class `timeline`. Steps and milestones share `timeline-line` on the section, and also take `timeline-steps` or `timeline-milestones`. The mark size is `--tl-mark`, set on `timeline-line` and overridden by `timeline-milestones`, so the rail, the padding and the mark are written once. Agenda does not use that rail. It reuses `.sk-list`, `.sk-rules` and `.sk-head`, and a link reuses `.btn-link`. `TIMELINE_CSS` is 1,073 bytes and is appended only when the page has a Timeline. It follows the theme layer, after the testimonials sheet. The step number is an element in the list, not a counter in `::before`. There is no glass hook: the section is a list, not a card, a button or a photo.

### Call to action

Call to action `layout` is `band` (the centred gradient, and the default), `split` (the heading beside the button) or `panel` (an inset card). Split and panel share the class `cta-open`, and also take `cta-split` or `cta-panel`. `CTA_LAYOUT_CSS` is 1,566 bytes and is appended only when a Call to action uses `split` or `panel`. The shared rules are written once against `cta-open`. The fill, the ink, the button colours, the columns and where the button sits are custom properties. A `tone` sets them, and `cta-panel` overrides the ones that would paint the section full-bleed, so the card keeps the colour and the page shows around it. The panel centres its words with `.sk-center`, so that page also receives the primitive sheet. `cta-split` is a hook with no rules of its own. It follows the theme layer, after the timeline sheet. A page that omits `layout`, or sets `band`, does not receive it, and the section stays `cta-band`, so existing pages stay byte-identical. The button stays at least 48px. The heading stays an `h2` and sets no tracking, so a brand heading rule still reaches it. The glass hook stays the `btn` class. The sheet is less specific than the glass step-aside, so glass can still clear the button fill.

## Custom CSS

Site-wide CSS is not a theme. It is stored on the brand as `customCss` and is published and rolled back with the brand. On each page the style sheet is, in order: the theme CSS (or the brand's token rewrite of it, with a heading rule or a framed-photo rule when the brand shape asks for one), the optional shell sheets, a non-white logo-pill override when one is set, carousel CSS when that page has a carousel, match-thermometer CSS when that page has a MatchThermometer, gift-picker CSS when an ImpactTiers block uses `layout: picker`, donation-preview CSS when the page has a DonationEmbed, section-rhythm CSS when a block sets `background` to `card` or `warm`, divider and spacer CSS when the page has a Divider or a Spacer, button-group CSS when the page has a ButtonGroup, prose quote CSS when the page or the footer stores a rich-text quote, logo-cloud CSS when the page has a LogoCloud, hero-layout CSS when a Hero uses split or text, shared primitive CSS when a section uses one, card-layout CSS when a CardGrid uses plain, overlay, rows or a label, dark-section CSS when a block sets `background` to `dark`, numbers-layout CSS when a Numbers section uses plain or band, team CSS when the page has a Team, testimonials CSS when the page has a Testimonials section, timeline CSS when the page has a Timeline, call-to-action layout CSS when a Call to action uses split or panel, the site CSS, plugin CSS, then each section's CSS. Section CSS is stored beside `props` as `css` and is prefixed to that section when the page is rendered. See [ADR 0019](decisions/0019-custom-css.md).

The published style block is capped at 127,159 bytes, counted as UTF-8. Site CSS may use 32768 of that and one section may use 8192. The shell (theme plus every optional shell sheet) is capped at **29751 bytes** on its own. The original shell cap was 24576, which is the old 65536 minus site and section. It is not `89143 - 32768 - 8192`. Menu A deleted the boxed hamburger, the narrow mega panel and a duplicate see-through weight rule. The shell still measured 29751 bytes, 5175 over 24576, so the shell cap and the page cap each rose by that overrun. Before Menu A the shell was 24260 of 24576, with 316 bytes of headroom. The extra 10240 bytes are `BLOCK_CSS_MAX_BYTES`, an allowance for inline block sheets. Those sheets are appended only on pages that use the feature, and they must not be folded back into the shell cap. Plugin CSS reserves another 8192 (`PLUGIN_CSS_PAGE_MAX_BYTES`), also outside the shell cap. Shell sheets are `THEME_CSS`, `HEART_CSS`, `UTILITY_CSS`, `BANNER_ACCENT_CSS`, `FOOTER_COLUMNS_CSS`, `OVER_HERO_CSS`, `TILE_CSS` and `HERO_CAROUSEL_CSS`. The budget test adds all of them. Measured on the current public theme: `THEME_CSS` 19778, `HEART_CSS` 191, `UTILITY_CSS` 333, `BANNER_ACCENT_CSS` 224, `FOOTER_COLUMNS_CSS` 2203, `OVER_HERO_CSS` 2935, `TILE_CSS` 1516, `HERO_CAROUSEL_CSS` 2552. The eight shell sheets together are 29732 bytes, 19 under the 29751 cap. The trust-strip height rule no longer repeats `.trust-logo` (the picture already sits inside `.trust-item`), which is those 13 bytes. LogoCloud reuses the `.trust-logo` filter and is not inside `.trust-item`, so the 2rem cap stays on the trust strip. Section rhythm (`.bg-card` and `.bg-warm`) and the donation-form preview could not fit in that spare, so they are optional block sheets: `RHYTHM_CSS` is 158 bytes and is emitted only when a block sets `background` to `card` or `warm`; `DONATE_PREVIEW_CSS` is 937 bytes and is emitted only when the page has a DonationEmbed. `THERMOMETER_CSS` is 4595 bytes and `PICKER_CSS` is 4512. `CONTACT_CSS` is 386 bytes and is emitted only when the page has a ContactDetails block. It did not fit in the 38 bytes left, so `BLOCK_CSS_MAX_BYTES` went from 10240 to 10752. The five earlier block sheets are 10588 of that 10752, with 164 bytes to spare. `SPACE_CSS` is 243 bytes and is emitted only when the page has a Divider or a Spacer. The three sizes are one custom property, `--sk-gap`, set to `--space`, twice `--space`, or `--section-y`. A divider pads with it and a spacer uses it as height, so the sheet is that scale plus the hairline. It does not fit in the 164 bytes left. The allowance is what a page may ship when it includes every optional block sheet, and that whole allowance sits inside the per-page cap. The allowance and the page cap each grow by the measured 243 bytes, to 10995 and 100,138, so the 164 bytes of spare stay. `BUTTON_ROW_CSS` is 145 bytes and is emitted only when the page has a ButtonGroup. It fits in that spare, so the allowance stays 10995. The seven block sheets together are 10976 of 10995, with 19 bytes to spare. A worst-case page (every shell sheet, all seven block sheets, a full site stylesheet, a full section stylesheet and a full plugin CSS reserve) is 89860 bytes. The page cap is the sum of the caps, so it also counts the 8192 reserve for per-type site CSS and the 2048 for Liquid Glass: 29751 + 10995 + 32768 + 8192 + 8192 + 8192 + 2048 = 100,138. The shell cap was not raised. The block allowance and the page cap each rose by 512 for the contact sheet, and by 243 for the divider and spacer sheet. `PROSE_QUOTE_CSS` is 160 bytes and is emitted only when the page or the footer stores a rich-text quote. A four-value padding shortened to `padding-left`, which is why the sheet is 160 rather than 161. It does not fit in the 19 bytes left. The allowance and the page cap each grow by the measured 160 bytes, to 11155 and 100,298, so the 19 bytes of spare stay. The eight block sheets together are 11136 of 11155. A worst-case page (every shell sheet, all eight block sheets, a full site stylesheet, a full section stylesheet and a full plugin CSS reserve) is 90020 bytes. The page cap is the sum of the caps: 29751 + 11155 + 32768 + 8192 + 8192 + 8192 + 2048 = 100,298. The shell cap was not raised. The block allowance and the page cap each rose by 160 for the prose quote sheet. `LOGO_CLOUD_CSS` is 51 bytes and is emitted only when the page has a LogoCloud. The cards grid and the `.trust-logo` filter are already in the shell, so the sheet only keeps a logo link from underlining or turning accent-coloured. It does not fit in the 19 bytes left. The allowance and the page cap each grow by the measured 51 bytes, to 11206 and 100,349, so the 19 bytes of spare stay. The nine block sheets together are 11187 of 11206. A worst-case page (every shell sheet, all nine block sheets, a full site stylesheet, a full section stylesheet and a full plugin CSS reserve) is 90071 bytes. The page cap is the sum of the caps: 29751 + 11206 + 32768 + 8192 + 8192 + 8192 + 2048 = 100,349. The shell cap was not raised. The block allowance and the page cap each rose by 51 for the logo-cloud link rule. That 100,349-byte cap still left built-in sheets outside every named allowance, so a showcase page with a video hero, a sized hero, the consent banner and every reserve full was rejected. Those sheets now have allowances of their own, and the 19 bytes of spare under the block allowance stay. `HERO_VIDEO_CSS` is 2,217 bytes and `HERO_SIZE_CSS` is 417. Both are emitted only on a page that uses them. The block allowance grows by those 2,634 bytes, to 13,840. The eleven block sheets are 13,821 of 13,840. The showcase layer is 10,650 bytes of source and 10,076 after the site sanitiser, which is what the page ships, so `THEME_LAYER_CSS_MAX_BYTES` is 10,076. `CHROME_CSS_MAX_BYTES` is 2,362: the consent banner is 916 and is emitted only when it is on, the two logo-pill rules together are 113, and the font reserve is 1,333. That reserve is `@font-face` for the three longest families the brand schema allows (1,014: Atkinson Hyperlegible, Source Serif 4 and Space Grotesk; a site may load any three of six, not all six), a heading rule at the 160-character maximum (218), and the body stack growing from the 59-character default to 160 (101). `FOCAL_CSS_MAX_BYTES` is 1,024. A focal rule is `img.fp-<x>-<y>{object-position:<x>% <y>%}`. The longest, both coordinates at 100, is 41 bytes, and the next longest is 39. Twenty-six such rules are 1,016 bytes, with 8 bytes left in the reserve. The shell cap was not raised. `SHAPE_CSS_MAX_BYTES` is 237: the capitals heading rule is 104 bytes, the framed-photo rule is 129, two newlines join them, and the longest `:root` growth past today's values is 2 bytes (a lifted shadow and airy section spacing together). Those rules are written only when headings or photos are not today's values, so a brand with no shape adds nothing and the shell stays 29,732 of 29,751. The page cap is the sum of the caps: 29,751 + 13,840 + 32,768 + 8,192 + 8,192 + 8,192 + 2,048 + 10,076 + 2,362 + 1,024 + 237 = 116,682. `HERO_LAYOUT_CSS` is 2,750 bytes and is emitted only when a Hero uses `split` or `text`. It does not fit in the 19 bytes left. The block allowance and the page cap each grow by those 2,750 bytes, to 16,590 and 119,432, so the 19 bytes of spare stay. The twelve block sheets together are 16,571 of 16,590. The page cap is the sum of the caps: 29,751 + 16,590 + 32,768 + 8,192 + 8,192 + 8,192 + 2,048 + 10,076 + 2,362 + 1,024 + 237 = 119,432. The shell cap was not raised. `SK_PRIMITIVES_CSS` is 1,203 bytes and `CARD_LAYOUT_CSS` is 1,086. The primitive sheet is emitted only when a section uses a primitive, and the card-layout sheet only when a CardGrid uses plain, overlay, rows or a label. They follow the theme layer, after hero-layout CSS, so a theme's card rules do not paint over them. They do not fit in the 19 bytes left. The block allowance and the page cap each grow by those 2,289 bytes, to 18,879 and 121,721, so the 19 bytes of spare stay. The fourteen block sheets together are 18,860 of 18,879. The page cap is the sum of the caps: 29,751 + 18,879 + 32,768 + 8,192 + 8,192 + 8,192 + 2,048 + 10,076 + 2,362 + 1,024 + 237 = 121,721. The shell cap was not raised. The dark-section sheet is 252 bytes and is emitted only when a section sets `background` to `dark`. It is generated from the brand's colours, and every brand writes 6-digit hex, so it is that size for every brand. It follows the theme layer, after the card-layout sheet. It does not fit in the 19 bytes left. The block allowance and the page cap each grow by those 252 bytes, to 19,131 and 121,973, so the 19 bytes of spare stay. The fifteen block sheets together are 19,112 of 19,131. The page cap is the sum of the caps: 29,751 + 19,131 + 32,768 + 8,192 + 8,192 + 8,192 + 2,048 + 10,076 + 2,362 + 1,024 + 237 = 121,973. The shell cap was not raised. `STATS_LAYOUT_CSS` is 919 bytes and is emitted only when a Numbers section uses `plain` or `band`. Plain and band share `stats-open`, and the rule colour is one custom property that the band overrides. It follows the theme layer, after the dark-section sheet. It does not fit in the 19 bytes left. The block allowance and the page cap each grow by those 919 bytes, to 20,050 and 122,892, so the 19 bytes of spare stay. The sixteen block sheets together are 20,031 of 20,050. The page cap is the sum of the caps: 29,751 + 20,050 + 32,768 + 8,192 + 8,192 + 8,192 + 2,048 + 10,076 + 2,362 + 1,024 + 237 = 122,892. The shell cap was not raised. `TEAM_CSS` is 845 bytes (the plan draft was 259) and is emitted only when a page has a Team. Square photos, round portraits and the single column stay on the primitive sheet. It follows the theme layer, after the numbers-layout sheet. It does not fit in the 19 bytes left. The block allowance and the page cap each grow by those 845 bytes, to 20,895 and 123,737, so the 19 bytes of spare stay. The seventeen block sheets together are 20,876 of 20,895. The page cap is the sum of the caps: 29,751 + 20,895 + 32,768 + 8,192 + 8,192 + 8,192 + 2,048 + 10,076 + 2,362 + 1,024 + 237 = 123,737. The shell cap was not raised. `TESTIMONIALS_CSS` is 783 bytes and is emitted only when the page has a Testimonials section. It follows the theme layer, after the team sheet. The plan draft was 446 bytes; the measured sheet is 783. It does not fit in the 19 bytes left. The block allowance and the page cap each grow by those 783 bytes, to 21,678 and 124,520, so the 19 bytes of spare stay. The eighteen block sheets together are 21,659 of 21,678. The page cap is the sum of the caps: 29,751 + 21,678 + 32,768 + 8,192 + 8,192 + 8,192 + 2,048 + 10,076 + 2,362 + 1,024 + 237 = 124,520. The shell cap was not raised. `TIMELINE_CSS` is 1,073 bytes and is emitted only when the page has a Timeline. Steps and milestones share `timeline-line`, and the mark size is one custom property that milestones overrides. Agenda reuses the shared list, rule, head and text-link primitives, so the sheet does not redraw them. It follows the theme layer, after the testimonials sheet. It does not fit in the 19 bytes left. The block allowance and the page cap each grow by those 1,073 bytes, to 22,751 and 125,593, so the 19 bytes of spare stay. The nineteen block sheets together are 22,732 of 22,751. The page cap is the sum of the caps: 29,751 + 22,751 + 32,768 + 8,192 + 8,192 + 8,192 + 2,048 + 10,076 + 2,362 + 1,024 + 237 = 125,593. The shell cap was not raised. `CTA_LAYOUT_CSS` is 1,566 bytes and is emitted only when a Call to action uses `split` or `panel`. Split and panel share `cta-open`, and the fill, the ink and the button colours are custom properties that the tone sets and the panel overrides. It follows the theme layer, after the timeline sheet. It does not fit in the 19 bytes left. The block allowance and the page cap each grow by those 1,566 bytes, to 24,317 and 127,159, so the 19 bytes of spare stay. The twenty block sheets together are 24,298 of 24,317. The page cap is the sum of the caps: 29,751 + 24,317 + 32,768 + 8,192 + 8,192 + 8,192 + 2,048 + 10,076 + 2,362 + 1,024 + 237 = 127,159. The shell cap was not raised.


The editor canvas prefixes that same sheet with `.sb-canvas` (`app/utils/theme-css.ts`). The scoper reads one line at a time. A rule keeps its `{` on the selector line. A line that starts with `@` is copied through, so the theme sheets contain no `@keyframes` (a keyframe would paint outside the canvas). Selector commas are split on that line, so a selector must not hide a comma inside `:is()`. Commas inside `color-mix()` stay in the declaration, after `{`. Carousel, thermometer, gift-picker, donation-preview, section-rhythm, divider and spacer, button-group, logo-cloud, hero-layout, shared-primitive, card-layout, dark-section, numbers-layout, team, testimonials, timeline, and call-to-action layout rules on the canvas use the same scoper, and only when the page has that feature.
## Section types

Sections in the main menu (`/sections`; the old Settings address redirects there; editor and up; agents: `set_component_style`, and `list_components` shows `site_css` and `site_defaults`) keeps two things per section type, core or plugin, in `component_settings` in the site database:

- **CSS** for every section of that type, checked like custom CSS (4,096 bytes per type; a page carries at most 8,192 bytes of it). Core types are scoped to `[data-sb-type="Quote"]`; that attribute is drawn only when the type has CSS, so other pages stay byte-identical. Plugin types use their `data-sb-plugin` hook. The editor shows a live preview. Saving re-renders the live site. Each release pins the CSS (`componentCss` in the manifest), and a site rollback puts it back.
- **Defaults**: props laid over the type's sample when a section is added (the page editor and agent `add_component` and `create_page`). They must name the type's fields and pass its schema. Existing sections keep their props.

## Liquid Glass

Off by default. An admin turns it on per site (Settings > Publishing; `glass.enabled` in site settings, `glass.manage` is admin only) and can switch it off or set a tint per hookable type in Sections: Hero, VideoHero and CallToAction buttons, CardGrid cards, the Numbers strip, the donation box, Gallery, TextAndImage and StoryBeforeAfter photos, FAQ items, core Testimonials cards, and the Testimonials plugin and Gift tiers items. The header (button, logo, phone menu) and footer logo follow the site toggle (no Sections row). A section opts out with `--sk-glass: off` in its own CSS. With glass off, pages are byte-identical to before.

When on, the renderer adds `data-glass` to those elements, the step-aside rules (`GLASS_STEP_ASIDE_CSS`, after the theme and before the site CSS, same specificity as the theme rules they mirror, no `!important`), per-type `--sk-glass-tint` rules before the type CSS, and `<script type="module" src="/glass.js">`. The release then carries `glass.js`, `glass-engine.js` and `glass.css` (all of it in `@layer sk-glass`, so any user rule wins). `glass.js` stays off for reduced motion or transparency, Save-Data, low-end devices and no WebGL2, and loads the engine when a hook nears the viewport. The engine only draws a canvas behind the element, through the CSSOM, so the page CSP is unchanged. Clear glass yields if the user's CSS still paints a background; tinted glass takes a plain painted colour as its tint (a background image still makes it yield). Plugin surfaces step aside after the plugin CSS (`GLASS_PLUGIN_STEP_ASIDE_CSS`). The hookable types and where each hook goes are `GLASS_HOOKS` (buttons, frosted cards, and gallery photo lenses; see the ADR addendum). The page style cap holds a 2,048-byte glass reserve (`GLASS_CSS_PAGE_MAX_BYTES`). The runtime is built from the fork at a pinned commit by `scripts/glass-build.mjs` into `server/theme/glass-assets.generated.ts`. Kill switches: `SITEBUILDER_GLASS=off` (every site, next render), the site toggle, or a rollback (releases pin the toggle and the per-type glass). See [ADR 0027](decisions/0027-liquid-glass-per-site.md).

## Open questions

- How are third-party themes reviewed if the project becomes open source?

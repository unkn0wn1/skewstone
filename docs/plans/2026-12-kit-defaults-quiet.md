# Plan: premium kit defaults, after the quiet title and menu

**Status:** implemented on this branch.
**Date:** 19 Dec 2026.
**Slug:** `kit-defaults`. **Size:** M, one pull request.
**Dev-server port:** 3438. Never 3000.
**Repo:** `/www/skewstone`. Copy this file into the PR as `docs/plans/2026-12-kit-defaults-quiet.md`. `docs/plans/2026-12-kit-defaults.md` is already the plan PR #418 shipped.

Read `/www/skewstone-wt/plans/_common.md` before implementing. Work in a worktree with hooks. Never `--no-verify`. Never `git stash`. Never add a lint suppression. Open a PR and wait until CI is green. Do not merge.

PR #418, "Leave the default title, menu and hero quiet", is merged. This plan covers what that change left. Build the recommendations in [Decisions](#decisions). They are written down so they can be reversed before the PR, not so the work waits.

## Problem

Building a real site, Studio Halden, over MCP on 17 Dec showed that a starter still reads as a template. The first pass named three causes: a pill behind the site title, a grey circle behind the menu button, and a darkened hero. About 6 KB of custom CSS got an editorial look.

PR #418 fixed the first two, and only part of the third. On `origin/main` (`b8bf744b`, after #426):

- The site title is plain type (`shared/theme-css.ts:240`). A brand that sets `logoPill` still paints that pill on a see-through header (`shared/theme-css.ts:786`).
- The menu button is a 44px control with no filled circle (`shared/theme-css.ts:219-223`). `tests/e2e/menu-a.spec.ts:344` asserts the radius is 0.
- The cover scrim is one gradient at the bottom: ink at 58 percent, then 22 percent, then clear by 42 percent of the height (`shared/theme-css.ts:323`). The showcase theme keeps its heavier scrim (`shared/themes.ts:21`).

The published kits on 19 Dec still look like a template in four places. Screenshots were taken from kit snapshots published with `scripts/publish-kit.ts` and served on port 3438. Paths are under `/www/skewstone-wt/plans/kit-defaults-shots/`.

1. **The cover photograph is still darkened, including the top.** `#418` left the top of the photograph to the header fade. That fade is `linear-gradient(to bottom, ink 72 percent, transparent)` on `.site-header-over.js-over` (`shared/theme-css.ts:499`). Combined with the bottom scrim, the middle of a Riverside or Haven cover is the only relatively clear band, and even that is muted. Evidence: `riverside-home-desktop.png`, `riverside-home-mobile.png`, `riverside-about-desktop.png`, `haven-home-desktop.png`. `docs/site-kits.md:40-42` and the #418 changelog already say the rest of the photograph stays clear. The screenshots do not match that sentence.
2. **Lumenvale uses Ledger's brand and not Ledger's pages.** Ledger opens with a split hero on paper, plain cards, and a split call to action (`ledger-home-desktop.png`, `ledger-home-desktop-full.png`). Lumenvale copies Ledger's brand, theme, shape and new-section defaults (`shared/kits/lumenvale.ts:37`, `tests/kits/site-kits.test.ts:149-157`) and then opens every page with a cover hero (`shared/kits/lumenvale.ts:41`, `:156`, `:201`, `:226`, `:241`, `:252`). Home stats omit `layout`, so they draw as boxed tiles. Home cards omit `layout`, so they draw as boxed cards. The home call to action is a full accent band. Evidence: `lumenvale-home-desktop.png`, `lumenvale-home-desktop-full.png`, `lumenvale-home-mobile.png`, `lumenvale-about-desktop.png`, `lumenvale-services-desktop.png`. The generated artwork is already dark; the cover scrim and the header fade darken it again.
3. **Overlay cards paint a flat ink slab.** `.card-body` is ink at 82 percent (`shared/theme-css.ts:912`). Atelier's home and work pages use that layout. The photograph is visible only in a strip above the words. Evidence: `atelier-home-desktop-full.png`, `atelier-work-desktop.png`. `docs/11-theming.md:146` requires white text on an ink scrim of at least 75 percent, so any photograph still holds contrast. The slab can stay that dark behind the words and still show the rest of the picture.
4. **Atelier, Ledger and Gather already look like their kits.** Atelier's text hero, square button and plain hamburger are quiet (`atelier-home-desktop.png`, `atelier-home-mobile.png`). Ledger's split home is already the calm practice look. Gather is a poster on purpose (`gather-home-desktop.png`, `gather-home-mobile.png`). Those kits do not need a new shape. Atelier needs the overlay change in item 3, because that slab is theme CSS.

Haven and Riverside still use pill buttons, soft cards, framed photographs and boxed cards. That is Haven's chosen shape (`shared/kits/haven.ts:59-66`), not a leftover from #418. Changing it would make the charity starter look like Atelier.

A site created with no kit still gets the stock default: pill controls, 20px cards, a soft shadow, heavy headings (`DEFAULT_BRAND_SHAPE`, `shared/theme-css.ts:48-56`). The design guide already tells an agent that this stock look is undesigned (`server/services/agent/mcp-docs.ts:503-504`). Changing the stock shape would restyle every site that never set `brand.shape`. That is a separate decision, and this plan leaves it.

The shell currently measures 29,430 bytes. `SHELL_CSS_BYTES` in `shared/budgets.ts` is 29,943, and the cap is that size plus 10 percent. `CARD_LAYOUT_CSS` measures 1,086 bytes, the same as `CARD_LAYOUT_CSS_BYTES`. Numbers live once in `shared/budgets.ts`. Docs name the constant.

## Scope

- Finish the cover: the photograph stays the subject. The header fade and the bottom scrim darken only where type sits. Text contrast stays. The showcase theme keeps its heavier scrim.
- Overlay cards: a gradient behind the words, not a flat slab over the lower half. White text on ink of at least 75 percent, matching `docs/11-theming.md:146`.
- Lumenvale pages follow Ledger's house layouts: inner pages open with a split or text hero, home stats are plain, home and news cards are plain, the home call to action is split. Home may keep one cover photograph if the quieter scrim holds. See decision 2.
- Keep every accessibility check: contrast, focus, tap targets. The published-site quality job stays green.
- Screenshots of each kit home, desktop and mobile, before and after, attached to the PR. The before set from this plan is the starting evidence.
- Docs: `docs/site-kits.md`, `docs/11-theming.md`, and a changelog fragment.

## Out of scope

- Putting the title pill or the menu circle back, or changing `logoPill`. #418 already decided those.
- Restyling Gather, or changing Haven's framed photographs, pill buttons or boxed cards.
- Changing `DEFAULT_BRAND_SHAPE`, the stock tokens, or the stock fonts. A site with no kit keeps today's look.
- A new theme, a kit `customCss` sheet, or a third showcase-like layer. The template-library plan already rejected a new theme for this.
- Button weight, the footer logo chip, the accent call-to-action band on Haven and Riverside, and nav-item pill radii. Those follow the kit shape.
- Rewriting an existing site that was already created from a kit. Kit page changes apply when a site is created from the kit. Theme CSS reaches a live site on the next upgrade re-render (`server/services/upgrade-rerender.ts`).
- Raising a visitor budget. Page weight, Lighthouse, paint and layout stay as they are.
- The public demo tag. Day-to-day deploys and the demo ship separately.

## Design

### Cover hero and the header fade

Two rules paint the photograph today.

- `.hero::after` in `THEME_CSS` (`shared/theme-css.ts:323`).
- The see-through bar in `OVER_HERO_CSS` (`shared/theme-css.ts:499`), emitted only when the page has a leading cover.

Quiet both. The top of the photograph stays clear enough that a face, a crate, or the generated Lumenvale artwork is still the picture. Type on the photograph keeps a text shadow, which the over-hero rules already set (`shared/theme-css.ts:502-506`). The bottom gradient sits behind the heading, the line under it, and the button, and is clear well before the middle of a tall cover.

Do not invent a second overlay element. Do not add a kit-only scrim. One default, used by every kit on the default theme.

The showcase layer still replaces `.hero::after` with its own heavier stack (`shared/themes.ts:21`, and the mobile rule at `:56`). Leave that.

`BUNDLE_ID` stays `theme-default-5` unless a later decision says a look change needs a new id. Existing releases already re-render on upgrade.

If a quieter gradient is a few bytes longer and the shell no longer fits `SHELL_CSS_MAX_BYTES`, set `SHELL_CSS_BYTES` to the new measured size. That is the whole budget change. Do not copy the new number into a doc.

### Overlay cards

Replace the flat `background: color-mix(in srgb, var(--ink) 82%, transparent)` on `:where(.cards-overlay) .card-body` with a gradient that is at least 75 percent ink behind the title, the text and the link, and clear toward the top of the card. Keep the selectors at the same specificity. Keep `#fff` as the only literal colour.

`CARD_LAYOUT_CSS` is emitted only when a CardGrid uses plain, overlay, rows or a label. A page of boxed cards stays byte-identical. If the new rule no longer fits `CARD_LAYOUT_CSS_MAX_BYTES`, set `CARD_LAYOUT_CSS_BYTES` to the new measured size.

Atelier is the kit that shows this. Any later overlay grid on another site gets the same rule.

### Lumenvale pages

Lumenvale keeps Ledger's brand. The pages should look like that brand.

Recommended page changes, in `shared/kits/lumenvale.ts`:

- Home stays a cover, tall, with the existing heading and button. The quieter scrim is what makes that photograph readable. `overHero` stays true, which `tests/kits/site-kits.test.ts:159` already asserts.
- About, What we do, News and Contact open with a split hero, or a text hero when a short inner page does not need a photograph. They do not open with a darkened cover.
- Home stats set `layout: 'plain'`.
- Home cards and the news cards set `layout: 'plain'`. Four businesses may stay four items; the grid already wraps.
- The home call to action sets `layout: 'split'`, matching Ledger's default.

Do not copy Ledger's pages. Lumenvale keeps its words, pictures, header button and footer.

`look.defaults` already equals Ledger's defaults. New sections added later already start as split heroes and plain cards. The starter pages themselves are what still ignore that.

Riverside and Haven pages stay as they are, apart from the shared cover CSS.

### Existing sites

A theme CSS change reaches a live site when the install upgrades and the upgrade re-render runs, or when someone rebuilds the site. Content does not change.

A Lumenvale page-layout change does not rewrite a site that already exists. A new site created from the kit gets the new pages. The public demo picks that up on the next demo tag, which this PR does not cut.

## Files and layers

This work is theme CSS and kit data. It does not add a handler, an operation, a repo, a composable or a policy check.

| File | Change |
| --- | --- |
| `shared/theme-css.ts` | Cover scrim, over-hero header fade, overlay card gradient |
| `shared/themes.ts` | No change. Showcase keeps its scrim |
| `shared/kits/lumenvale.ts` | Inner heroes, stats, cards, home call to action |
| `shared/kits/haven.ts`, `riverside.ts`, `ledger.ts`, `atelier.ts`, `gather.ts` | No page rewrite |
| `shared/budgets.ts` | Only if a measured sheet no longer fits its cap |
| `tests/header-extras.test.ts` | Over-hero title stays plain; update any asserted fade or title rule that this PR changes |
| `tests/e2e/menu-a.spec.ts` | Menu radius stays 0. No new circle |
| `tests/card-layouts.test.ts` | Overlay still emits the card-layout sheet; contrast floor stays |
| `tests/theme-budget.test.ts` | Shell and card-layout caps, importing `shared/budgets.ts` |
| `tests/sections-golden.test.ts` and `tests/fixtures/sections-default`, `shell-default` | `npm run golden:regen`. Markup stays. The inlined theme sheet and its hash move |
| `tests/kits/site-kits.test.ts` and `tests/fixtures/kits/lumenvale/` | Markup changes. `UPDATE_KIT_FIXTURES=1` only for Lumenvale. Riverside fixtures stay unless a cover class changes, which it should not |
| `tests/contrast.test.ts`, brand contrast | Still pass. A shape still adds no contrast warning |
| `docs/11-theming.md`, `docs/site-kits.md` | The quieter cover, the overlay gradient, Lumenvale's openings |
| `changes/unreleased/kit-defaults-quiet.md` | One bullet |

`docs/17-testing-and-budgets.md` already names the constants and does not copy the numbers. Leave it, unless a cap name itself changes.

The design guide does not need a new sentence. Its cap is `DESIGN_GUIDE_MAX_CHARS`. Do not raise it.

## Acceptance

Concrete, from a kit published the same way as this plan's screenshots.

- Riverside, Haven and Lumenvale home covers: the site title is plain type, the menu button has no filled circle, and the photograph is recognisable in the upper half. Faces, crates and the Lumenvale artwork are not sitting under a 72 percent ink wash. The heading, the line under it, and the button stay readable.
- A brand with `logoPill` still paints that pill. A dark see-through header stays plain type.
- The showcase theme still uses its heavier scrim. A golden or a unit check that reads the showcase `.hero::after` still finds that stack.
- Atelier overlay cards show the photograph above the words. The words sit on ink of at least 75 percent. White text stays white.
- Lumenvale About, What we do, News and Contact do not open with a cover photograph. Home stats are plain figures, not boxed tiles. Home cards are plain, not boxed. The home call to action is split, not a full-width accent band.
- Ledger and Gather home pages look as they do in `ledger-home-desktop.png` and `gather-home-desktop.png`, apart from any shared overlay or cover rule they do not use.
- Haven and Riverside keep framed photographs, pill buttons and boxed cards.
- The cover band behind the words keeps at least `COVER_SCRIM_MIN_INK_PCT` ink, checked by a unit test. axe does not judge text on a photograph.
- axe on every published kit page reports no serious or critical violation. Lighthouse stays at or above `LIGHTHOUSE_PERFORMANCE_MIN`. HTML stays under `HTML_GZIP_MAX_BYTES`. CSS stays under `CSS_GZIP_MAX_BYTES`.
- The menu button stays 44px, with a visible focus outline. Buttons stay at least 48px tall.
- No kit gains `customCss`.

## Tests

CI does not run pixel-diff screenshots. `docs/17-testing-and-budgets.md` lists a visual Playwright layer; `.github/workflows/ci.yml` does not have that job. The published-site quality job is the visual and accessibility gate that actually runs: `scripts/site-quality-serve.ts` publishes every kit, Lighthouse reads the manifest, and `tests/a11y/published.spec.ts` runs axe.

Run, and keep green:

- `tests/theme-budget.test.ts` — shell, card-layout, page cap. Import the constants. Do not paste a new byte count into a doc.
- `tests/sections-golden.test.ts` and the shell goldens — after `npm run golden:regen`. The diff is the inlined sheet, not the markup.
- `tests/kits/site-kits.test.ts` — every kit still parses, contrast warnings stay empty, each page stays under the page cap. Lumenvale fixtures change because the markup changes. Riverside fixtures stay.
- `tests/header-extras.test.ts` — over-hero title rules, `logoPill` still opt-in.
- `tests/card-layouts.test.ts` — overlay markup and the sheet id.
- `tests/contrast.test.ts` — brand pairs, focus rings.
- `tests/e2e/menu-a.spec.ts` — 44px menu, radius 0. This is the e2e check #418 already tightened.
- Published-site quality on CI: Lighthouse and axe for Riverside, Lumenvale, Haven, Ledger, Atelier and Gather.

The builder also photographs each kit home at 1440 and 390, before and after, and attaches those images to the PR. Port 3438. Full-page shots wait until lazy images have loaded; a viewport shot of the cover is the one that shows the scrim.

Do not add a new CI screenshot job in this PR.

## Docs and changelog

- `docs/site-kits.md:40-42`: say what the cover, the header fade and the overlay cards actually do after this change. Keep the `logoPill` and showcase sentences.
- `docs/site-kits.md` Lumenvale is described as Ledger's look. Add that the pages now open the way Ledger's look does: one cover on home if decision 2 keeps it, split or text on the inner pages, plain numbers and plain cards.
- `docs/11-theming.md`: the cover scrim sentence, the over-hero fade, and the overlay scrim. Overlay text stays white on ink of at least 75 percent.
- `docs/17-testing-and-budgets.md`: no number to edit. If a measured const in `shared/budgets.ts` moves, this page still only names it.
- Changelog fragment `changes/unreleased/kit-defaults-quiet.md`:

`- **Quieter covers and overlay cards.** A cover photograph stays visible above the words, overlay cards no longer hide the picture under a flat slab, and a new Lumenvale site opens its inner pages the way Ledger does.`

The #418 fragment stays. This is a second change.

No `docs-site/guide/` page currently describes the kit look. Do not add one. Agent docs stay as they are: no tool changes.

## Size

M. One PR. Theme CSS, overlay cards, Lumenvale pages, goldens, Lumenvale fixtures, docs, changelog, screenshots.

A split is possible and not recommended: the CSS without the Lumenvale pages would leave the public corporate demo opening every page with a darkened cover, which is the look this plan is for.

## Decisions

Build these unless the maintainer reverses them before the PR.

### 1. How quiet the cover becomes

**Question.** #418 left the top of the photograph to a 72 percent header fade, and kept a 58 percent scrim at the bottom. Do we quiet both, or only the bottom scrim?

**Recommendation.** Quiet both. The photograph is the subject. Type keeps its shadow. If a kit page fails, darken only the band behind the words, not the whole photograph.

**Review note (19 Dec).** axe cannot judge contrast over a background image. It reports text on a photograph as "needs review", not as a pass or a failure, so the published-site axe run is not a contrast gate for the cover. Use a rule instead. The band behind the heading, the line under it and the button keeps at least 55 percent ink at its darkest, and the type keeps the over-hero text shadow. A unit check in `tests/header-extras.test.ts` or `tests/contrast.test.ts` reads the gradient stops from `THEME_CSS` and asserts that floor. Name the floor once in `shared/budgets.ts`, for example `COVER_SCRIM_MIN_INK_PCT`. The before and after screenshots in the PR are the visual check.

**Why.** The screenshots after #418 still show a darkened cover. The docs already promise the rest of the photograph stays clear. Leaving the 72 percent fade would keep that promise false.

### 2. Lumenvale home opening

**Question.** Ledger's home is a split hero. Lumenvale's home is a tall cover of generated artwork. Should Lumenvale home become a split hero too?

**Recommendation.** Keep one cover on the Lumenvale home, with the quieter scrim. Inner pages stop using a cover. Home stats, cards and the call to action follow Ledger's plain and split layouts.

**Why.** The public demo's home is that artwork. A split home would make Lumenvale look like Ledger with different words, which is already true of the brand, and would drop the one photograph the home is built around. Inner pages repeating that darkened cover are what make the site look like a template. If the quieter cover still fails axe on the home, switch the home to split rather than darken the photograph again.

### 3. Overlay cards

**Question.** Overlay text needs a dark scrim. Do we keep the flat 82 percent slab, or change it to a gradient?

**Recommendation.** A gradient, still at least 75 percent ink behind the words.

**Why.** Atelier is the quiet kit, and the slab is the one template mark left on its home. The contrast rule in `docs/11-theming.md` is about the text, not about covering the picture.

### 4. Stock default shape

**Question.** A site with no kit still gets pill buttons, 20px cards and a soft shadow. Should this PR change `DEFAULT_BRAND_SHAPE`?

**Recommendation.** No. Leave the stock shape. Kits already set their own. Changing the stock default restyles every site that never set a shape, including sites that chose that look by leaving it alone.

**Why.** The 17 Dec complaint was the starter look. The kits are the starters. The design guide already tells an agent to agree a look before building on the stock default.

### 5. Existing live sites

**Question.** Theme CSS will change live covers and overlay cards on the next upgrade re-render. Kit page layouts will not rewrite an existing Lumenvale. Is that acceptable?

**Recommendation.** Yes. CSS is the published look, and upgrade re-render already exists so a look fix reaches a live site. Page layout is content. An existing Lumenvale keeps its pages until someone edits them or creates the site again. The public demo takes the new pages on the next demo tag.

**Why.** Rewriting live pages from a kit would overwrite a real site's words. That is not this change.

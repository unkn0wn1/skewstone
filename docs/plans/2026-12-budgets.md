# Plan: one source for budget numbers, then premium kit defaults

Slug: `budgets` (PR 1), then `kit-defaults` (PR 2, branched from main after PR 1 merges). Size M each.
Dev-server port if needed: 3108.

## PR 1: state each budget number once

### Problem

Byte and size budgets (CSS caps per sheet, published-page weight, JS sizes, agent guide character budgets, token
budgets, PageSpeed targets) are repeated as literal numbers across code, tests and many docs. PR #404 was a 97-byte
CSS rule change that touched five docs. That makes small fixes expensive and scares off contributors.

### Scope

- Find every budget: search for the constants (for example in `shared/`, `server/services/`, `tests/`, the
  `published site quality` CI job) and the numbers they hold, and every place a doc repeats them
  (`docs/17-testing-and-budgets.md` is the obvious home; check `docs/`, `docs-site/`, ADRs, CONTRIBUTING).
- Each number lives once in code (one module, for example `shared/budgets.ts`, if they are not already in one).
  Tests import it.
- Docs name the budget and point to that module and, if useful, to one generated table, instead of repeating the
  number. If a generated table is worth it, generate it with the existing docs generator pattern
  (`scripts/docs-site-gen.ts` or `npm run agent-docs`) and add it to whatever check keeps generated docs current.
  ADRs keep historical numbers as history; only fix lines that state the current rule.
- Our own sheets get headroom where a budget is byte-exact today, so a small fix does not need a budget change.
  Decide a headroom rule (for example the cap is the current size plus 10 percent, rounded) and state it once in
  `docs/17-testing-and-budgets.md`. Do not loosen budgets that protect visitors (page weight, PageSpeed) beyond
  that rule.
- `tests/sections-golden.test.ts` fixtures stay byte-identical (read CONTRIBUTING).

### Acceptance

Changing one budget is a one-line code change, and no doc needs editing. CI green.

## PR 2: premium kit defaults

### Problem

Building a real site (Studio Halden, 18 Dec) showed the kit defaults look like a template: a pill behind the site
title, a grey circle behind the menu button, and a darkening layer on the hero image. It took about 6 KB of custom CSS
to get an editorial look.

### Scope

- In the default theme and the shipped kits (search `server/theme/`, `shared/theme-css.ts`, the kits under
  `server/services/kits/` and their fixtures in `tests/fixtures/kits/`), make the defaults quieter: no pill behind
  the site title, a plain menu button with no filled circle, and a hero overlay only where text sits on the image and
  contrast needs it (keep the contrast checks passing; a lighter gradient behind the text, not a flat darkening).
- Keep every accessibility check (contrast, focus states, tap targets). The published-site quality job must stay green.
- Regenerate kit fixtures with `UPDATE_KIT_FIXTURES=1` only for the intended changes, and check the diff is just
  those. Golden section fixtures must not change unless the renderer change is intended; if they do, explain why.
- Screenshots: if the builder can photograph a page (`preview_screenshot` or the e2e harness), attach before and
  after images of a kit home page at desktop and mobile widths to the PR.
- Docs: the kit docs (`docs/site-kits.md`) and the changelog fragment.

### Acceptance

A new site from each kit looks editorial out of the box; checks green; before/after screenshots in the PR.

## Decisions for this PR

- The numbers live in `shared/budgets.ts`. The old modules re-export them so existing imports keep working.
- Docs name each constant and do not copy the figure. A committed generated table would have to be regenerated on every change, so there is not one. `tests/budget-table.test.ts` fails if a table row copies the number.
- Headroom is the measured UTF-8 size plus 10 percent, rounded up (`sheetHeadroom`). It applies to stylesheets we ship, including the shell, the theme layer, chrome, focal rules and shape, which were exact or had only a few bytes spare. Round author allowances (site CSS, one section, the block allowance, plugin CSS, per-type CSS, glass) stay as they are. Visitor budgets (compressed page weight, Lighthouse, paint and layout timings) are unchanged. The published style block cap is only the sum of the allowances, so it moves when a sheet cap moves and is not given a further 10 percent.
- `lighthouserc.cjs` cannot import TypeScript, so it reads `LIGHTHOUSE_PERFORMANCE_MIN` out of `shared/budgets.ts`. Accessibility and best-practices scores in that file are separate assertions and stay as they were.

## Both PRs

Merge each yourself when CI is green (`gh pr merge <n> --squash`), delete the remote branch with
`gh api -X DELETE repos/unkn0wn1/skewstone/git/refs/heads/<branch>`, remove the worktree, and `git pull --ff-only` in
/www/skewstone. Start PR 2 from the updated main. Another agent may be cutting release v0.3.1 at the same time;
if `package.json` or `CHANGELOG.md` conflict on rebase, keep main's version and changelog, and keep your fragment in
`changes/unreleased/`.

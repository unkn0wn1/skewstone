# Plan: premium kit defaults

Slug: `kit-defaults`. Branched from main after the budgets pull request merged.

## Problem

Building a real site (Studio Halden, 18 Dec) showed the kit defaults look like a template: a pill behind the site
title, a grey circle behind the menu button, and a darkening layer on the hero image. It took about 6 KB of custom CSS
to get an editorial look.

## Scope

- In the default theme and the shipped kits, make the defaults quieter: no pill behind the site title, a plain menu
  button with no filled circle, and a hero overlay only where text sits on the image and contrast needs it.
- Keep every accessibility check (contrast, focus states, tap targets). The published-site quality job must stay green.
- Regenerate kit fixtures only for the intended changes. Golden section fixtures change only when the renderer change
  is intended.
- Screenshots of a kit home page at desktop and mobile widths, before and after.
- Docs: `docs/site-kits.md` and a changelog fragment.

## Decisions

- The default title has no background, padding or shadow. A brand that sets `logoPill` still paints that pill on a
  see-through header, with ink-coloured text, because that token is an explicit choice. A dark see-through header
  stays plain type.
- The menu button stays 44px, with a focus outline. The bars use the current text colour, so they stay visible on a
  light bar, a dark bar and a photograph. Opening the menu does not fill a circle behind them.
- The cover scrim is one gradient at the bottom of the photograph: ink at 58 percent, then 22 percent, then clear by
  42 percent of the height. The top of the photograph is left to the header's own fade. The showcase theme keeps its
  heavier scrim; that look is what the theme is for, and the shipped kits use the default theme.
- Golden HTML in `tests/fixtures/sections-default` and `tests/fixtures/shell-default` inlines the theme sheet, so
  `npm run golden:regen` rewrites those files. The markup is unchanged. Kit HTML fixtures name sheets and do not
  include declaration bytes, so they stay as they are.

## Acceptance

A new site from each kit looks editorial out of the box. Checks are green. Before and after screenshots of a Haven-like
home page are `docs/plans/kit-defaults-before-desktop.jpg`, `docs/plans/kit-defaults-before-mobile.jpg`,
`docs/plans/kit-defaults-after-desktop.jpg` and `docs/plans/kit-defaults-after-mobile.jpg`.

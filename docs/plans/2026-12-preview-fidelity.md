# Plan: previews that show what will be published

Slug: `preview-fidelity`. Size M. Dev-server port if needed: 3105.

## Problem (found while building a real site through MCP on 18 Dec)

1. **Brand drafts can't be previewed.** Done. A page draft preview uses the draft brand, and any draft header, footer, banner or menu, when those differ from the published versions. `preview_screenshot` says so in `note`.
2. **Lazy images drawn blank.** Done. The capture page rewrites `loading="lazy"` to `loading="eager"`, keeps the opening viewport so vh heroes match a visitor's screen, then waits up to 4 seconds for each photo to finish loading and for `img.decode()`, and for fonts. It scrolls through the page and returns to the top before the picture. `decoding="async"` photos below the fold can be loaded and still paint blank until they are decoded. A slow image does not fail the photograph.
3. **Plugin scripts stripped in previews.** Done, kept off. See the decision below. The section shows "This widget runs once the page is published."

## Decision the plan left open

Plugin scripts stay off in draft preview and share links.

A builder preview is served on the builder's origin. ADR 0011 keeps custom HTML out of that preview for the same reason: a script there could read a signed-in session if `script-src` and `connect-src` included the plugin's origins. A share link's enforced policy is `script-src 'self'` and `connect-src 'none'` (ADR 0022, `docs/15-security.md`). The link must not tell another site about the draft, and plugin script origins are exactly the addresses that would be told. ADR 0020 already said draft preview and share links strip these tags. The published page still loads the script and the origins.

## Out of scope

The publish budget numbers; new preview features.

Section-type preview and the site-part editor still draw the published brand. Share links stay pinned to the release plus their pinned versions, so a later brand draft does not show through an old link.

## Tests

- A draft brand change is visible in a draft page preview render (test the HTML or CSS the preview uses, not pixels).
- The capture path forces images to load (unit-test the page preparation step).
- Preview HTML for a page with an approved plugin includes its script and CSP origin, or the placeholder.

## Docs

`docs/agent-gateway.md` and the tool description for `preview_screenshot` (regenerate agent docs), and the GUI docs for previews if behaviour changes.

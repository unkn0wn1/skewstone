# Block model

Draft, with v1 choices decided in [ADR 0008](decisions/0008-editor-shape.md) (flat sections) and [ADR 0010](decisions/0010-zod-versioned-blocks-structured-rich-text.md) (Zod, versions, structured rich text). The page model is the heart of the system. The editor, the chat agent, the validator and the static generator all work on the same JSON.

## Borrowed from Puck

[Puck](https://puckeditor.com) stores a page as JSON with a list of `{ type, props }` items and a root. That shape is simple, easy for an AI to read and write, and easy to validate. We keep close to it so ideas and tooling can be borrowed, but we do not depend on Puck.

## Page document (sketch)

```json
{
  "schemaVersion": 1,
  "title": "Winter appeal",
  "seo": {
    "title": null,
    "description": "Help keep injured street animals warm this winter.",
    "image": "med_01J...",
    "canonical": null,
    "noindex": false
  },
  "blocks": [
    {
      "id": "b_7f3k",
      "type": "Hero",
      "v": 1,
      "props": {
        "heading": "Keep them warm this winter",
        "subheading": "Your gift pays for blankets, food and treatment.",
        "image": { "media": "med_01J...", "alt": "A rescued puppy wrapped in a blanket" },
        "cta": { "label": "Donate now", "href": "#donate" }
      },
      "css": "& { outline: 3px solid #b5471d; }"
    },
    {
      "id": "b_2m9q",
      "type": "RichText",
      "v": 1,
      "props": {
        "content": {
          "type": "doc",
          "content": [
            { "type": "paragraph", "content": [
              { "type": "text", "text": "Your gift pays for " },
              { "type": "text", "text": "blankets", "marks": [{ "type": "bold" }] },
              { "type": "text", "text": "." }
            ] }
          ]
        }
      }
    },
    {
      "id": "b_4k1z",
      "type": "DonationEmbed",
      "v": 1,
      "props": { "embed": "emb_01J...", "anchor": "donate" }
    }
  ]
}
```

Notes:

- `id` on every block (given by the server), so the agent and the diff view can refer to a block exactly.
- `css`, when present, sits beside `props`. It is the author's custom CSS for that one section (at most `SECTION_CSS_MAX_BYTES`, UTF-8, in `shared/budgets.ts`). It is checked on save. At render it is prefixed with the section id. Pages and blocks with no `css` stay as they were. See [ADR 0019](decisions/0019-custom-css.md).
- `schemaVersion` is the page document format; `v` is the version of that block type when it was written. Both are migrated forward on read (see below).
- Slug, path, parent, locale and template live on the page record, not in the document. See [13-data-model.md](13-data-model.md).
- **Blocks are a flat list in v1** ([ADR 0008](decisions/0008-editor-shape.md)). Layout variety comes from options on a block (for example `layout: "image-left"`). A Columns section ([ADR 0047](decisions/0047-content-model.md#columns)) keeps that list flat: the columns live in the block's props, and `schemaVersion` stays 1. Ordinary sections sit side by side. The ratio is a preset (`1:1`, `2:1`, `1:2`, `1:1:1`, `1:2:1` or `1:1:1:1`) and it chooses how many columns there are. That count does not change afterwards. The gap is small, medium or large. Below 700px the columns stack in the reading order. From 700px, CSS grid places each column from left to right. Keyboard and screen readers follow the reading order on every screen size. A hero or a video hero stays at the top of the page, and a Columns section cannot sit inside another. The outline nests each column. The inspector sets the ratio, the gap, the reading order and each column's alignment.
- **Rich text is structured JSON**, not HTML: paragraphs, headings (levels 2 to 4), bullet and numbered lists, quotes (a `blockquote` of paragraphs), and text with bold, italic and links (`https:`, `http:`, `mailto:`, `tel:` or a site path). The renderer produces the HTML, so there is nothing to sanitise and nowhere to hide a script.
- Donation forms are picked by registered embed id, never by pasting code.
- Images refer to media by id. The renderer turns that into a full `srcset`. See [05-image-pipeline.md](05-image-pipeline.md). An image ref is `{ "media" }` plus optional `alt` and `decorative`. When `alt` is left out or blank, and the ref is not marked decorative, the page uses the alt text and decorative flag stored on that library photo. A ref that sets its own `alt` keeps that text. The focal point is stored on the photo, not on the ref, and every use of the photo keeps that point in view.

## Block definition (sketch)

Each block type has a Vue component and a definition with its prop schema, rules, and a short `ai` guide (purpose, when to use, what it pairs with, when to avoid, fields, a good example and a bad anti-pattern). The page assistant and `list_blocks` read that catalogue from `shared/ai/block-guide.ts`. The definition looks like this:

```ts
defineBlock({
  type: 'Hero',
  version: 1,
  label: 'Hero',
  category: 'Headers',
  props: {
    heading: text({ required: true, maxLength: 80 }),
    subheading: text({ maxLength: 160 }),
    image: image({ required: true, slot: { width: 1280, height: 720 }, altRequired: true }),
    video: video({ optional: true, maxSizeMb: 4 }),
    cta: link({ optional: true }),
  },
  allowedIn: ['home', 'campaign', 'standard'],
  clientJs: false,
  migrations: {
    // 1: (props) => ({ ...props, layout: 'centred' }),  // from v1 to v2
  },
})
```

The prop schema is the single source of truth for:

- the editor form fields,
- validation of every save (from the editor or the agent),
- the tool descriptions given to the AI,
- image slot sizes for the crop step.

The schema format is **Zod**, which can also produce JSON Schema for the AI tool definitions ([ADR 0010](decisions/0010-zod-versioned-blocks-structured-rich-text.md)).

## Schema versions and migrations

- When a block's props change in a way old content would not pass, its `version` goes up by one and it registers a migration from the old version.
- Stored blocks are **migrated forward on read**: before validation, rendering, diffing or rollback. Upgrades also migrate stored drafts and live versions in bulk.
- Migrations must be pure functions with tests. A block type is never removed while content uses it; it is deprecated (hidden from the palette) first.
- Template rule changes (for example a newly required block) do not break existing pages. Those pages are flagged and the rule is enforced at their next publish.

## Brand constraints

Blocks never take raw colours, fonts or spacing. They take tokens from the brand pack (for example `tone: "primary" | "neutral" | "accent"`). That keeps every page on-brand whoever, or whatever, edits it.

## Versions and states

- Every edit is an operation in an edit log; snapshots of the draft are saved as versions, with autosaves coalesced so history stays readable. Sealed versions never change. See [13-data-model.md](13-data-model.md#versions-drafts-and-autosave).
- A page has a pointer to its current draft and its current published version.
- States: `draft`, `published`, `unpublished` (and historical review rows kept as publish log), defined once in [13-data-model.md](13-data-model.md#page-workflow-states).
- Page rollback means making an old version the new draft and publishing it. Site rollback follows release manifests ([ADR 0005](decisions/0005-rollback-and-approval.md)).

## Templates (page types)

A template is a set of rules, not a fixed layout:

- **Allowed blocks:** which block types may be added.
- **Required blocks:** which must be present before publish (for example a campaign page must have a donation form).
- **Starting blocks:** the blocks a new page of this type begins with.
- Order is not enforced in v1.

The starter Home, Standard and Campaign types allow Contact details, Team, Testimonials, Timeline, Pricing and Search. A page type saved with the original full library gains them when its rules are read, so an existing site can place the section without republishing the type. Story allows Search. It does not allow Contact details, Team, Testimonials, Timeline or Pricing.

## Starter blocks (MVP)

A new block sets `tier: 'core'` (it stays in the library, the Add panel and the agent catalogue, and off the all-blocks golden page so the fixture stays byte-identical). `starter` is only for a block whose sample belongs on that page, and `STARTER_BLOCKS` and `CORE_BLOCKS` are that field.

Hero (a single photo, a single video, a photo carousel, or a video carousel), VideoHero (a single muted looping video with a poster), RichText, TextAndImage, Image, Gallery, Quote, Stats, CardGrid, CallToAction, ButtonGroup (one to four buttons, primary or secondary, wrapping on a narrow screen), FAQ, DonationEmbed, Embed (allow-listed), ImpactTiers (tier buttons scroll to `#donate` and pre-fill a Virtuous CRM or Raise form via documented `amount` and `frequency` URL params plus `RaiseDonorsForms.settings.giftInfo`, with a highlighted amount hint as fallback), StripeDonation (amount buttons that are links to the owner's own Stripe Payment Links, with an optional other-amount link and an optional monthly group; no script and no Stripe API), DonationProgress, MatchBanner, StoryBeforeAfter, TrustStrip, ContactDetails (address, phone, email and optional opening hours), LogoCloud (partner or supporter logos in the existing cards grid: each is a media-library image with required alt text and an optional link; greyscale reuses the trust-logo filter, and the only added CSS is the logo link colour), Team (a list of real people: grid, list or names), Testimonials (real quotes with permission: a grid, one large quote, or a wrapping row; each quote has a name and an optional role and photo), Timeline (an ordered list: numbered steps, a milestones line, or agenda rows), Pricing (plans or a price list, with the price copied exactly), plus the header and footer from the shell.

Columns is a core section too. It puts ordinary sections side by side and stacks them in the reading order below 700px. It is not in the golden all-blocks page, so that fixture stays byte-identical. No kit page uses it.

Search is a core section too. It draws a search box. Results come from an index written at publish and ranked in the visitor's browser. The section is left out of that index, so its own heading is not a hit. It is not on the golden all-blocks page.

Divider and Spacer are core sections too. A divider is a horizontal rule (`<hr>`, a real separator). A spacer is empty vertical space and is hidden from assistive technology. Both take `space`: `small`, `medium` or `large`, which are steps of the theme scale (`--space`, twice `--space`, and `--section-y`), never a length in pixels. They are not in the golden all-blocks page, so those fixtures stay byte-identical. The sheet is one shared step (`--sk-gap`) plus the hairline, and it is added only on a page that uses one.

In the inspector, a field named layout or style is a radio group: the name of each enum value, and a small drawing when that value has one. A value with no drawing shows the name only. The stored value is the same one an agent sets, and undo restores the draft. Other enums stay a menu.

Hero's `mode`, `video`, `poster` and `slides` props were added on version 1, with no migration. Documents that omit them still validate, because `mode` defaults to `image` and the other fields are optional. That follows the rule already in [ADR 0010](decisions/0010-zod-versioned-blocks-structured-rich-text.md) and [Schema versions and migrations](#schema-versions-and-migrations): the version goes up only when a change would make old content fail. Without JavaScript a carousel keeps the first slide visible and hides the controls. The page references `/hero.js` only when a Hero is in a carousel mode with at least two slides, and the release writes that file only then. The look of these blocks is in [11-theming.md](11-theming.md).

Hero's `layout` is `cover`, `split` or `text`, also on version 1. Left out, it is `cover`: the full-bleed photo, and a saved page that omits `layout` renders the same HTML as before. `split` puts the heading beside the photo. `text` has no photo, and the photo is optional only then. `eyebrow` (40 characters) and `secondary` (a second button) are optional. A cover draws both: the eyebrow above the heading, and the second button beside the first, on a photo, a video and a carousel. A cover that sets neither stays the same HTML as before. On `split` and `text`, `tone` colours the band. On a cover, `tone` paints the band when `phone` is `stack` or `photo`, or when `frame` is `inset`. Otherwise it is stored and not drawn, and a check warns when that tone is neutral or accent. Split and text do not draw `mode`, `video`, `poster` or `slides`; a check warns when one of those is set, and the values stay stored. `size` is `short`, `medium`, `tall`, `full` or `photo`. Left out, the theme decides. `photo` follows the picture on a wide screen, still as a min-height. Cover options, all optional and omitted on an existing page: `phone` (`overlay`, `stack`, `photo`), `ink` (`light`, `dark`), `align` (`start`, `center`, `end`), `place` (`bottom`, `center`, `top`), `panel` (`none`, `card`), `headline` (`lines`, `run-in`, `pair`) and `frame` (`bleed`, `inset`). Below 700px, `stack` puts the words on the tone band above the photo, and `photo` puts the photo first. `run-in` keeps the heading as the `h1` and reads the subheading as the rest of the sentence. Split and text draw `headline` and ignore the other cover options; a check warns when one of those is set. A person sets this in the inspector and an agent sets it with `edit_component`; both go through the same page ops, and the change is a draft that can be undone.

Page list is a core section at version 1. It shows published pages from a folder, a page type, or a chosen set. The cards are filled from those pages when the page is drawn, so a draft rename of another page does not change the list until that page is published. A folder includes the pages under it, not the folder page itself. Home means every page except the home page. Hide-from-lists applies to a folder or a page type, and a chosen page is shown anyway. A page that asks not to be indexed still appears in the list. The title is the link. There is no extra button. It is not in the golden all-blocks page, so that fixture stays byte-identical, and Story does not allow it. Home, Standard and Campaign do. A person sets it in the inspector and an agent sets it with `edit_component`.

The page type on a card is the type stored on the release when that page was published. A draft change of page type does not move the page into or out of a type list until that page is published. A release from before that field falls back to the page row. Publishing or unpublishing any page redraws every live page that has a Page list, including one inside Columns. A folder with at least one published page also gets a feed: `/feed.xml` for the whole site, and `/news/feed.xml` for a folder at `/news`. Hide-from-lists and noindex both leave a page out of that feed. A nightly rebuild at 03:00 in the site's time zone (UTC until a zone is set) redraws those list pages so an expired pin or a past event drops without an edit.

CardGrid's `layout` is `cards`, `plain`, `overlay` or `rows`, also on version 1. Left out, or set to `cards`, it is the boxed grid, and a saved page that omits `layout` renders the same HTML as before. `plain` drops the boxes. `overlay` puts the words on the photo, and every card needs a photo. `rows` is a list with rules, for news and events. `columns` is `2`, `3` or `4`. Left out, or `3`, is today's grid (one column, then two, then three). Rows stay one column. Each card may take a `label` of up to 40 characters (a date or a category, in words). A person sets this in the inspector and an agent sets it with `edit_component`; both go through the same page ops, and the change is a draft that can be undone.

Team is a list of real people. `layout` is `grid`, `list` or `names`, on version 1. Left out, it is `grid`: photos, names, roles and short bios. `list` is a directory with a small photo. `names` shows names and roles only; photos and bios stay stored and are not drawn. `people` is 1 to 24. Each person needs a name, and may have a role, a 640×640 photo, a bio of up to 280 characters, and a link with the same rules as other links. Home, Standard and Campaign allow it. Story does not. It is not in the golden all-blocks page, so those fixtures stay byte-identical; list and names have their own goldens. The official `team-grid/Team` plugin stays a separate type, and its manifest says it is superseded by this section. The recipe `convert-plugin-section` copies its props into this section at the same place and removes the plugin section, in one draft. One undo puts the plugin section back. A person adds it in the editor and an agent adds it with `add_component`; both go through the same page ops, and the change is a draft that can be undone. Only name people the person named.

Testimonials is a new section at version 1. `layout` is `cards` (a grid, and the default), `feature` (one large quote) or `strip` (a wrapping row). One to nine items. Each item is a quote of up to 400 characters, a name of up to 60, an optional role of up to 80, and an optional photo. Feature takes exactly one quote. The markup is a `figure` with a `blockquote` and a `figcaption` inside `ul.cards`. Use a real quote, with permission. Never invent a quote or a name. A person sets this in the inspector and an agent sets it with `add_component` and `edit_component`; both go through the same page ops, and the change is a draft that can be undone. It is not in the golden all-blocks page. The official testimonials plugin stays a separate section (`testimonials/Testimonials`), and its manifest says it is superseded by this section. The recipe `convert-plugin-section` copies its props into this section at the same place and removes the plugin section, in one draft. One undo puts the plugin section back.

A section's `background` may be `card`, `warm` or `dark`, or left unset. Unset is today's background. `dark` inverts that section: the text uses the page colour and the section uses the ink colour, and muted, line, surface and band follow. Links use the text colour. Buttons keep the accent and its text. It is optional at version 1, so a saved page that omits it renders the same HTML as before. Hero, VideoHero, Call to action and Match banner do not take it. A person sets it in the inspector and an agent sets it with `edit_component`; both go through the same page ops, and the change is a draft that can be undone.

Stats's `layout` is `boxes`, `plain` or `band`, also on version 1. Left out, or set to `boxes`, it is the row of tiles, and a saved page that omits `layout` renders the same HTML as before. `plain` drops the boxes and draws large numbers with a rule between them. `band` fills the section with the accent colour and draws the numbers in the accent text colour. The value stays before its label. A person sets this in the inspector and an agent sets it with `edit_component`; both go through the same page ops, and the change is a draft that can be undone.

Timeline is a core section on version 1. `layout` is `steps` (numbered, and the default), `milestones` (a line of dates) or `agenda` (programme rows). Left out, it is `steps`. The markup is an `ol`. In `steps` the number is in the page, with `aria-hidden="true"`, because the list already announces the position. It is not a CSS counter. Each item has a title, an optional date or time (`when`, 40 characters), optional text (280) and an optional link, checked the same way as other links. Steps and milestones take 2 to 12 items. Agenda takes 2 to 24. Home, Standard and Campaign allow it. A page type saved with the previous full library gains it on read. Story does not. It is not in the golden all-blocks page, so those fixtures stay byte-identical. A person sets this in the inspector and an agent sets it with `add_component`, `edit_component` or `create_pages`; both go through the same page ops, and the change is a draft that can be undone. Only dates and events the person gave belong here.

Call to action's `layout` is `band`, `split` or `panel`, also on version 1. Left out, or set to `band`, it is the centred band, and a saved page that omits `layout` renders the same HTML as before. `split` puts the heading beside the button. `panel` draws an inset card. The button stays at least 48px tall and the heading stays an `h2` in every layout. `tone` still colours the band, the split and the card. A person sets this in the inspector and an agent sets it with `edit_component`; both go through the same page ops, and the change is a draft that can be undone.

Gallery's `layout` is `grid`, `mosaic` or `columns`, also on version 1. Left out, or set to `grid`, it is the square grid, and a saved page that omits `layout` renders the same HTML as before. `mosaic` keeps the square crop and the first photo spans two by two from 700px. `columns` leaves each photo at its own shape: the picture is drawn without a crop slot, and the image keeps its width and height. A person sets this in the inspector and an agent sets it with `edit_component`; both go through the same page ops, and the change is a draft that can be undone.

TextAndImage's `style` is `contained`, `bleed` or `overlap`, also on version 1. Left out, or set to `contained`, the photo stays in the column, and a saved page that omits `style` renders the same HTML as before. `bleed` runs the photo to the edge of the screen. `overlap` puts the copy on a card over the photo; the card uses the surface colour and the ink colour. Left or right stays `layout`. A person sets this in the inspector and an agent sets it with `edit_component`; both go through the same page ops, and the change is a draft that can be undone.

FAQ's `layout` is `accordion` or `columns`, also on version 1. Left out, or set to `accordion`, it is the list of questions that open one at a time, and a saved page that omits `layout` renders the same HTML as before. `columns` shows every answer in a description list, two columns from 700px. The question is a `dt` and the answer is a `dd`. There is no FAQPage structured data on either layout. Glass hooks the accordion's `details` and does not hook the columns list, which is open text with no card surface. A person sets this in the inspector and an agent sets it with `edit_component`; both go through the same page ops, and the change is a draft that can be undone.

The Add panel reads `group` from the block definition. When a section omits it, the heading is the category. The six categories come first (Headers, Text, Media, Lists, Calls to action, Embeds), then any other heading from A to Z. Quote, Logo cloud, Testimonials and Team set `group` to People and proof. Numbers (`Stats`), Timeline and Pricing leave it unset, so they stay under Lists. `category` stays one of the six, which is what Page types and the Sections screen use. `list_components` returns `group` only when it is set, on the summary and the full detail.

Pricing is a core section on version 1. `layout` is `plans` or `list`. Left out, it is `plans`: up to four offers in the existing tiers grid, each name an `h3`. `list` is up to 24 prices, the name then the price, on that same grid with `.sk-list` so it stays one column. A feature list uses `.sk-list` the same way. A price is text, at most 24 characters, copied exactly, including any VAT wording. There is no currency logic. A name is at most 80 characters and an introduction at most 240, matching a card title and an Impact tiers introduction. A highlighted item needs a tag of up to 24 characters. Plans highlight at most one. The dotted leader on a list is an empty pseudo-element, so it is not read out. Pricing is not in the golden all-blocks page. A person adds and edits it in the inspector and an agent uses the same page ops. Both are drafts that can be undone.

## Open questions

- How are reusable sections (for example the same donate panel on many pages) handled? Likely a site-part-like record referenced by id, after v1.

# Site kits

**Type:** reference. A kit is the plain data for a starter site: its look, its pages and its pictures.
Riverside and Lumenvale, the two public-demo sites, are kits. Creating one of those sites reads the kit.
`create_site` takes `kit` (`riverside`, `lumenvale`, `haven`, `ledger`, `atelier` or `gather`) and `content` (default true). `content` false applies the look only: brand, site parts and per-type defaults. Menus that would point at a page are left out. An unknown kit is refused, and the message lists the keys. A page that fails a blocking check stays a draft. The reply names that page and the checks, and the other pages are published. The create does not publish past the check. A create that fails says why, and the half-made site is removed. Global, Sites calls that operation. The command is `npx tsx scripts/site.ts create --kit <key>` (`--no-content` for the look only). `riverside` and `lumenvale` are the public demo. Haven, Ledger, Atelier and Gather are starters and are not public demos.

The files are `shared/kits/schema.ts` (`siteKitSchema`), one file per kit, and `shared/kits/index.ts` (`SITE_KITS`).
The format is version 1 (`version: 1`). A kit is data.

```ts
{
  key: 'riverside', version: 1, label: 'Riverside Community Pantry',
  summary: '…',
  look: {
    brand: { tokens, fonts, theme: 'default', shape: { corners: 'soft', controls: 'pill', shadow: 'soft', density: 'regular', scale: 'regular', headings: 'regular', images: 'framed' }, menuStyle: 'centred', logo: '@logo' },
    header: { style: 'simple', appearance: 'light', overHero: true, menuKey: 'main', cta: { label: 'Give food', page: 'give-food' }, utility: null },
    footer: { paragraphs: ['…'], layout: 'columns', appearance: 'dark' },
    defaults: { Stats: { layout: 'plain' }, Testimonials: { layout: 'feature' }, CallToAction: { tone: 'accent' } },
  },
  content: {
    media: [{ key: 'hero', file: 'scripts/demo-media/hero-delivery.webp', filename: 'pantry-delivery.webp', alt: '…', credit: '…' }],
    menus: { main: [{ label: 'About', page: 'about' }] },
    pages: [{ key: 'home', path: '/', title: '…', pageType: 'home', seo: { description: '…' }, sections: [{ type: 'Hero', props: { image: { media: '@hero', alt: '…' } } }] }],
  },
}
```

`look.defaults` is the per-type settings a new section starts with. It is present on every kit. Riverside's brand
and these defaults are Haven's object: the default theme, Haven's colours, shape and type, plain numbers, a feature
testimonial, and an accent call to action. Pages stay Riverside's. The header stays simple, with Give food, because
Haven's button points at `/give`, a page this site does not publish. The footer keeps the pantry's address. Lumenvale
uses Ledger's brand, theme and defaults: the object in `shared/kits/lumenvale.ts` is Ledger's look, not a copy of the
colours and layouts. Its pages, pictures, header and footer stay Lumenvale's, so a section already on the site keeps
its own layout. A new Lumenvale site opens home with one cover, and About and What we do with a split hero. News and
Contact open with a text hero. Home numbers and cards are plain, and the home call to action is split. Haven sets
the same defaults on its own pages. Atelier sets a text hero, overlay cards in two columns,
a columns gallery, a split call to action, and a testimonial strip. A default names the type's own fields and, laid
over the type's sample, passes its schema. The Cards sample includes the same sample photo the builder preview already
draws, so an overlay default passes that check. Ledger sets the layouts its pages use. Haven uses the default theme,
with its own shape.

The default theme leaves the site title as type, with no pill behind it. The menu button is a 44px control with
three bars and no filled circle. A cover hero keeps at least `COVER_SCRIM_MIN_INK_PCT` ink from the top of the
text block down through the heading, the line and the button, and fades out in the 4rem above that block. A light
fade sits on the see-through header. The rest of the photograph stays clear. Overlay cards fade
from that photograph into ink of at least 75 percent behind the words. A brand that sets `logoPill` still paints
that pill on a see-through header, and the text on it stays the ink colour. The showcase theme keeps its heavier
scrim.

## Pictures

A section names a picture with `@key`, for example `{ media: '@hero', alt: '…' }`. The id is assigned when the site is
created, and the `@key` is replaced then. The same form names an embed (`embed: '@donate'`).

`credit` stays on the media entry. Riverside's photos are the files in `scripts/demo-media/`. Haven recompresses eight
of those Unsplash photographs into `scripts/demo-media/haven/`. Atelier's eight Unsplash photographs are files under
`scripts/demo-media/atelier/`. Lumenvale's pictures are drawn from a palette and a seed when the site is created, and
its logo is an SVG in the kit. Haven's logo and partner marks, Ledger's logo and sample accreditation marks, and
Atelier's logo and client marks, are SVG in the kit. Ledger's office photographs are in `scripts/demo-media/ledger/`.
It reuses three Riverside portraits. Gather's photographs are in `scripts/demo-media/gather/`, and its sponsor marks
and wordmark are SVG in the kit. `import_kit_media` turns those SVG marks into PNG. The read reply does not
include the picture bytes.

## News dates

Lumenvale's posts store `daysAgo`. The date on the page is that many days before the day the site is built, so a new
demo still looks recently updated. A card list can say `{ source: 'news', limit: 3 }` and is filled from those posts.
The article pages are added after the news page. The post text is stored once.

## What a kit can also carry

The two demo kits also record what those sites already did:

- search settings (`allowIndexing` and `robotsTxt`)
- a banner saying the site is the public demo. Only the demo build publishes it, and its edit link `@adminUrl` is the demo builder's address. A site made from the kit on any install has no banner
- an embed (Riverside's donation form)
- `plugins: 'official'`, which installs the official plugins before the pages are built
- extra section types on a page type, so Riverside's pages can use those plugins

A kit is checked before it is trusted: it parses with `siteKitSchema`, every page passes `validatePageDoc` against the
block registry, the brand passes `brandDocSchema` with no contrast warnings, and the header and footer pass the
site-part schemas. Every page renders under the page CSS cap.

## Haven

Haven is a starter for a local charity. It is its own kit, with generic words and sample photos. The public demo
uses this brand, theme and per-type defaults on Riverside's pages. The type is Source Serif 4 for headings and Atkinson Hyperlegible for body text, on warm
paper with a terracotta accent and a gold highlight. Haven's own header is centred and light. The footer is dark, in columns.
The opening is a tall cover. A cover draws an eyebrow and a second button when the page sets them; Haven sets neither. Cards are boxed, with photos. Numbers are plain. A quote is one large quote, and the
partner marks sit under it. The donation form, the map and the volunteer form are samples: the page shows the words,
and no third-party script or frame loads until those samples are replaced. The home page figures and the appeal totals are `—` and `£—`, sample stand-ins, not live numbers. Its photos are files under
`scripts/demo-media/haven/`. `get_site_kit` names them in `uploads` (key, filename, alt, focal, credit, bytes).
`import_kit_media` reads those files. The reply does not include the picture bytes. The logo and partner marks are
SVG in the kit, and `import_kit_media` turns them into PNG.

Pages: Home (`/`), About (`/about`), Get help (`/get-help`), Give (`/give`), Volunteer (`/volunteer`), Stories
(`/stories`) and one story (`/stories/sample`).

## Ledger

Ledger is a starter for a local practice: an accountant, a solicitor, a clinic or a trade. It is not a public demo site.
The look is calm and compact. Manrope is the heading and the body. The page is cool white with navy ink, one teal accent,
hairline borders and no card shadow. The header is simple and light, with the placeholder phone number and a Book a call
button. The footer is light columns. New sections start as a split hero, plain cards in three columns, a split call to
action, questions in two columns, and a team list.

Prices are examples, written `£—`. Names are "Name Surname". Quotes say "Sample quote". The phone number is 01234 567890.
The map and the booking form use the sample addresses. The page shows a note, and no frame loads until those samples
are replaced.

Pages:

- Home `/`
- Services `/services/`
- One service `/services/advice/`
- Prices `/prices/`
- About `/about/`
- Contact `/contact/`

## Atelier

Atelier is a quiet starter for a studio or a portfolio. Fraunces display headings, Inter for body text, square
corners, airy spacing, and plain photos at their own shape. The paper is off-white, the ink near-black, and the
accent is one vermilion. The header is a light hamburger with no button. The footer is simple and light. Dark
bands are dark sections. New sections start as a text hero, overlay cards in two columns, a columns gallery, a
split call to action, and a testimonial strip. Figures on the sample project are an em dash (`—`), the same stand-in
Ledger uses. The sample-content warning names that section. It does not block the publish. Photos are files under `scripts/demo-media/atelier/`. `get_site_kit` names them in
`uploads`. `import_kit_media` reads those files, and turns the SVG logo and client marks into PNG. The reply does
not include the picture bytes.

Pages: Home (`/`), Work (`/work`), one project (`/work/sample`), Studio (`/studio`) and Contact (`/contact`).

## Gather

Gather is a starter for a hall, a club or an event. The page is light paper with an electric accent, a yellow highlight and dark bands. Headings are Space Grotesk, in capitals and bold. Body text is Manrope. Corners are round, controls are pills, and the shadow is lifted. The header is simple and dark, with a Tickets button. The footer is columns, and dark. Photos are files under `scripts/demo-media/gather/`. Sponsor marks and the wordmark are SVG in the kit, and `import_kit_media` turns them into PNG. The map and the enquiry form use the same sample sentinels as Haven, so the published page shows text and no third-party script. Ticket and room prices are `£—`, the home page figures are `—`, and each price list has one line saying they are examples. The one sample event is a child of What's on, at `/whats-on/sample-event`.

Pages: Home (`/`), What's on (`/whats-on`), Event (`/whats-on/sample-event`), Hire (`/hire`), Membership (`/join`).

## An existing site

`list_site_kits` and `get_site_kit` are read operations. Anyone who can read pages can call them, in the builder and
through an agent token. The same two operations back Brand and Design and the new-page dialog.

`list_site_kits` returns a short summary of each kit: key, label, summary, a colour preview, fonts and shape. It does
not return pages or file bytes. A `get_site_kit` reply, look or pages, stays within `GET_SITE_KIT_MAX_BYTES` (`shared/budgets.ts`). The page bodies are most of
that. The pictures are not in it.

`get_site_kit` takes `key` and `part`. `part` is required on every call, including the one that fills in `media_ids`, and it must be exactly `look` or `pages`. Leaving it out fails validation. `look` returns payloads for `edit_brand`, `set_header`, `set_footer` and
`set_component_style` (one entry per type that has defaults). `pages` returns `create_pages` batches, plus `create_embed`
entries the pages still need. `page_key` limits that to one page. The reply does not include the picture files.

A read never writes, and it never returns the picture bytes. Picture `@key` values stay in the payloads until the
caller passes `media_ids`, and embed `@key` values stay until `embed_ids`. `uploads` is a manifest: `key`, `filename`,
`alt`, `focal` (a percent, or null), `credit`, and `bytes`. `import_kit_media` reads those files on the server, stores
them through the same path as `upload_media` (same role, same library row, same undo), and sets alt and focal from the
kit. It returns `media_ids` (`@key` to an id). The same site, kit and key returns that id again and does not add a
copy. `credit` stays on the manifest for the person to read. The media library does not store it. The caller then
calls `get_site_kit` again with the ids. Do not send a brand or page write while `ready` is false.
When the pages use plugin sections, `plugins` is `official` and `page_types` lists the extra section types to allow
(`update_page_type`, then `publish_page_type`) before `create_pages`.

There is no operation that applies a whole kit. Brand is a draft, then a snapshot when it is published. Per-type
defaults are their own snapshot. Pages are a draft. Each of those undoes on its own.

The `restyle-site` recipe lists the kits, reads the look, imports the pictures, edits the brand draft, publishes by
the normal path, and offers per-type defaults. It does not change page content. Header and footer payloads are on the
look reply; they are applied only when the person asks. Brand and Design has "Start from a kit", which loads the look
into the brand draft and can undo that draft. New page has "From a kit page". Both call these operations, including
`import_kit_media`.

A logo that is an SVG in the kit is turned into PNG in memory, the same way creating a site does, when
`import_kit_media` runs. Artwork is drawn to WebP in memory the same way. A file picture is read from
`scripts/demo-media/` under the app root. The image sets `SITEBUILDER_APP_ROOT=/app`. The built server's
`import.meta.url` is `file:///_entry.js`, so a path climbed from that URL is `/` and does not see the files.
With the variable unset, a built server uses `/app` when that directory contains the photos. The working
directory is used only after that, and only when it contains the photos: that is how `node .output/server/index.mjs`
finds the checkout. A working directory of `/` does not. Tests and scripts walk up from the real module. The built
server looks beside the app, not inside the bundle. Nothing is copied into the site's library until `import_kit_media`
runs.

## Sample content

Publishing a page warns when a section still has sample content from a kit. The warning does not stop the publish.
The same warning is returned to the builder and to an agent token (`publish_page` and `run_checks`). The builder
lists it above the page, and each line jumps to that section.

A section is listed when any of these is true:

- Its props still match a kit's starter props. The comparison is a hash of the section type and props. Media ids,
  embed ids, `@adminUrl`, other generated ids, and dates written from the build clock are normalised away, so two
  sites made from the same kit share the hash. Nothing is stored on the section. Every kit in `SITE_KITS` is included,
  including a kit added later.
- The page draws a sample embed (`your-form`, the sample map address, or the sample Calendly address).
- A placeholder from `KIT_PLACEHOLDERS` in `shared/kits/schema.ts` is still in the props: `TBC`, `£—`, a figure that
  is only `—`, "Sample quote", or "Name Surname".

The message is "This page still has sample content from the kit", then the reason (`starter text`, `sample embed`,
`placeholder figure`) and the section id. One warning per section.

`TBC` is still the blocking placeholder check, for a page an editor or the assistant writes. Kit starter figures
use `—` or `£—`. This warning names them, and they do not block a publish. Creating a site does not send an
override reason. The quality publish of a kit does not either: a kit page has to pass the same gate as any other page.
If a page still fails a blocking check when a site is created, that page stays a draft, the rest are published, and
the reply lists the page and the checks.

## Published-site quality

CI checks the published pages of the seeded Riverside demo, the Lumenvale site (Lumenvale's pages with Ledger's look, on the default theme), and every other kit in
`SITE_KITS`. `scripts/site-quality-serve.ts` publishes the starters, serves each site on a port it assigns, and writes
`.data/site-quality/manifest.json` (`kit`, `origin`, `paths`, `lighthouse`). The published-page axe run reads
`paths`. Lighthouse reads `lighthouse`. For a starter the two lists are the same. Both come from the kit.

A starter contributes every page it publishes. Riverside's axe run is every kit page. Its Lighthouse run is those
pages except Get food, which this job has checked with axe only. Lumenvale is axe only: every kit page, plus the first
news article. Adding a kit does not mean editing the workflow, `lighthouserc.cjs` or `tests/a11y/published.spec.ts`.

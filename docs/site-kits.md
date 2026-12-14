# Site kits

**Type:** reference. A kit is the plain data for a starter site: its look, its pages and its pictures.
Riverside and Lumenvale, the two public-demo sites, are kits. Creating one of those sites reads the kit.
`create_site` takes `kit` (`riverside` or `lumenvale`) and `content` (default true). `content` false applies the look only: brand, site parts and per-type defaults. Menus that would point at a page are left out. An unknown kit is refused, and the message lists the keys. Settings, Sites and the setup wizard's first step call that operation. The command is `npx tsx scripts/site.ts create --kit <key>` (`--no-content` for the look only). `riverside` and `lumenvale` are the kit keys.

The files are `shared/kits/schema.ts` (`siteKitSchema`), one file per kit, and `shared/kits/index.ts` (`SITE_KITS`).
The format is version 1 (`version: 1`). A kit is data.

```ts
{
  key: 'riverside', version: 1, label: 'Riverside Community Pantry',
  summary: '…',
  look: {
    brand: { tokens, fonts, theme: 'showcase', menuStyle: 'simple', customCss: '…', logo: '@logo' },
    header: { style: 'simple', appearance: 'light', overHero: true, menuKey: 'main', cta: { label: 'Give food', page: 'give-food' }, utility: null },
    footer: { paragraphs: ['…'], layout: 'columns', appearance: 'dark' },
    defaults: {},
  },
  content: {
    media: [{ key: 'hero', file: 'scripts/demo-media/hero-delivery.webp', filename: 'pantry-delivery.webp', alt: '…', credit: '…' }],
    menus: { main: [{ label: 'About', page: 'about' }] },
    pages: [{ key: 'home', path: '/', title: '…', pageType: 'home', seo: { description: '…' }, sections: [{ type: 'Hero', props: { image: { media: '@hero', alt: '…' } } }] }],
  },
}
```

`look.defaults` is the per-type settings a new section starts with. It is present on every kit. Riverside and Lumenvale
leave it empty, matching the sites as they are today.

## Pictures

A section names a picture with `@key`, for example `{ media: '@hero', alt: '…' }`. The id is assigned when the site is
created, and the `@key` is replaced then. The same form names an embed (`embed: '@donate'`).

`credit` stays on the media entry. Riverside's photos are the files in `scripts/demo-media/`. Lumenvale's pictures are
drawn from a palette and a seed when the site is created, and its logo is an SVG in the kit.

## News dates

Lumenvale's posts store `daysAgo`. The date on the page is that many days before the day the site is built, so a new
demo still looks recently updated. A card list can say `{ source: 'news', limit: 3 }` and is filled from those posts.
The article pages are added after the news page. The post text is stored once.

## What a kit can also carry

The two demo kits also record what those sites already did:

- search settings (`allowIndexing` and `robotsTxt`)
- a banner, whose edit link is `@adminUrl` and is filled in with the install's admin address
- an embed (Riverside's donation form)
- `plugins: 'official'`, which installs the official plugins before the pages are built
- extra section types on a page type, so Riverside's pages can use those plugins

A kit is checked before it is trusted: it parses with `siteKitSchema`, every page passes `validatePageDoc` against the
block registry, the brand passes `brandDocSchema` with no contrast warnings, and the header and footer pass the
site-part schemas. Every page renders under the page CSS cap.

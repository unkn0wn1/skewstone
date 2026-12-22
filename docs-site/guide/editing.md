---
title: Editing overview
---

# Editing overview

Pages are drafts until someone publishes them. The editor and the assistant change the same page model: a list of blocks, such as a hero, text, columns, a gallery, an embed, or Custom HTML when that site setting is on. Columns put ordinary sections side by side, and stack them in the reading order on a narrow screen.

A Hero opens the page. Cover is the default: the words sit on the photo. On a phone you can stack the words above the photo, or put the photo first. You can also choose dark text, where the words sit, a card behind them, a heading and subheading that read as one sentence, an inset frame, and a height that follows the photo. The inspector and the assistant set the same fields.

The assistant uses the same blocks and checks as the person it acts for. Section CSS follows the same edit right as the section (`page.edit`).

A new page starts from a page type. The page type says which blocks are allowed and which ones the page must include. Images come from the media library. The builder makes smaller copies when you upload, so the published page does not serve the original file.

The page tab holds the title, the address, the search title and description, the social image, and whether search engines should skip the page. It also holds a date, tags, "hide from lists", and "hide from site search". A page list uses those. Hiding a page keeps it out of folder and page-type lists. A list of pages you picked still shows it. A folder with published pages also has a feed. The whole site is `/feed.xml`, and a folder at `/news` is `/news/feed.xml`. A hidden page, or a page that asks not to be indexed, is left out of the feed.

The page preview in the editor uses the draft brand and any draft header, footer, banner or menu when those are not live yet. Publishing the page does not publish the brand or those parts. A plugin section that ships a script shows its layout and a note that the widget runs once the page is published. The script does not run in the preview.

The library also keeps documents (PDF, Word, Excel, PowerPoint, OpenDocument, csv and plain text) and a WOFF2 font you upload. A document is a download. On a button or a web address, **Choose a file** writes the document’s address. Site-wide custom CSS can load an uploaded WOFF2 with `@font-face`. A font file from somewhere else is refused.

## Sections

**Sections** is under Design and setup (designers and up). It lists every section type, core and plugin, with a live preview in
the middle and the type's **CSS** and **defaults** on the right. A button makes the preview full screen.

- **CSS** styles every section of that type at once, and goes live for all of them when you save (the site is re-rendered).
- **Defaults** are the starting values for sections of that type added later, by the editor or by an AI. Sections already on pages keep what they have.

Both are checked on save, and both are kept with each release, so a site rollback puts them back too.

An admin can turn **Liquid Glass** on for a site in **Settings, Releases** (off by default). When it is on, buttons and cards on the public site are drawn as liquid glass; the theme underneath stays, and visitors with reduced motion, no WebGL or a low-end phone see the ordinary look. In Sections you can turn glass off or tint it for each section type, and a section's own CSS can switch it off with `--sk-glass: off`.

An admin can turn on visitor search in **Settings, SEO and redirects** (**Let visitors search this site**). The published site then searches in the browser. A page marked noindex, or hidden from site search, stays out of that search.

Donation forms, videos, maps and sign-up forms are embeds from a provider you already use. Virtuous CRM and Virtuous Raise are different products: register the matching provider under Forms and embeds. A Raise form is a donation form unless you mark it as a lead form. See [Donation forms](/guide/donation-forms). A generic iframe can frame any https page whose host an admin has allowed under Settings, Security. To take a gift with your own Stripe account, add a Stripe donation section: it is only links to Payment Links you create. See [Take donations with Stripe Payment Links](/guide/stripe-donations). Skewstone does not take the payment itself.

## Compare a rebuild with the old site

When you are moving an existing site into Skewstone, check a handful of widths rather than chasing pixel match at every size. From a checkout of this repository:

```bash
npm run compare-widths -- https://old.example.org/ https://new.example.org/
```

That writes one side-by-side PNG per width (360, 390, 768, 1024, 1366 and 1920 by default) under `./compare/<timestamp>/`, with the old page on the left. Pass one URL to photograph a single page. `--widths`, `--height` (0 keeps the full page) and `--out` change the defaults. If a cookie banner covers the old site, hide it with `--dismiss "#CybotCookiebotDialog"` or another selector. The command also prints whether either page scrolls sideways, and names a few visible elements that stick out.

Next: [Review and publish](/guide/review-and-publish).

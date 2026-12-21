// Inputs for the sections golden. The HTML next to this file is written by
// scripts/regen-golden.ts. Do not hand-edit those HTML files.
// Hero mode cases cover the four Hero modes. The sample hero in all-blocks stays a single image.
import { Hero, SAMPLE_EMBED_ID, SAMPLE_MEDIA_ID, SAMPLE_VIDEO_ID, STARTER_BLOCKS, TextAndImage } from '../../../shared/blocks/library'
import { emptyPageDoc, type PageDoc } from '../../../shared/page'
import { DEFAULT_THEME_TOKENS, themeCssFromTokens } from '../../../shared/theme-css'
import type { EmbedCatalogEntry, MediaCatalogEntry, SiteRenderContext } from '../../../server/services/render'

export const SECTION_RENDER = { pageId: 'pg_sections', versionId: 'ver_1', path: '/' } as const

/** Pinned clock for the MatchThermometer countdown. The sample ends 2026-12-02T04:59:59.000Z. */
export const SECTION_NOW = new Date('2026-11-23T01:00:00.000Z')

export interface SectionCase {
  name: string
  doc: PageDoc
  site: SiteRenderContext
}

/** Stable ids, each matching the block id rule (b_ plus 4 to 16 letters or digits). */
const BLOCK_IDS: Record<string, string> = {
  Hero: 'b_hero',
  VideoHero: 'b_videohero',
  RichText: 'b_richtext',
  TextAndImage: 'b_textandimage',
  Image: 'b_image',
  Gallery: 'b_gallery',
  Quote: 'b_quote',
  Stats: 'b_stats',
  CardGrid: 'b_cardgrid',
  CallToAction: 'b_calltoaction',
  FAQ: 'b_faq0',
  DonationEmbed: 'b_donationembed',
  Embed: 'b_embed',
  ImpactTiers: 'b_impacttiers',
  DonationProgress: 'b_donationprogress',
  MatchBanner: 'b_matchbanner',
  MatchThermometer: 'b_matchthermo',
  StoryBeforeAfter: 'b_storybeforeafter',
  TrustStrip: 'b_truststrip',
  ContactDetails: 'b_contactdetails',
  LogoCloud: 'b_logocloud',
}

const image: MediaCatalogEntry = {
  id: SAMPLE_MEDIA_ID,
  width: 1280,
  height: 720,
  alt: null,
  decorative: false,
  status: 'ready',
  kind: 'image',
  mime: 'image/jpeg',
  cropRatios: [],
}

const video: MediaCatalogEntry = {
  id: SAMPLE_VIDEO_ID,
  width: null,
  height: null,
  alt: null,
  decorative: false,
  status: 'ready',
  kind: 'video',
  mime: 'video/mp4',
  cropRatios: [],
}

// DonationEmbed and Embed samples share SAMPLE_EMBED_ID, so one catalog entry
// covers both. Virtuous makes the donation block render its box.
const form: EmbedCatalogEntry = {
  id: SAMPLE_EMBED_ID,
  provider: 'virtuous',
  name: 'Example donation form',
  config: { formId: 'example-form' },
}

function sectionSite(themeCss?: string): SiteRenderContext {
  return {
    name: 'Example charity',
    origin: 'https://example.org',
    titlePattern: '{page} | {site}',
    allowIndexing: true,
    defaultSocialImage: null,
    tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
    header: null,
    footer: null,
    banner: null,
    menus: {},
    pagesById: {},
    media: { [SAMPLE_MEDIA_ID]: image, [SAMPLE_VIDEO_ID]: video },
    mediaComplete: true,
    embeds: { [SAMPLE_EMBED_ID]: form },
    ...(themeCss ? { themeCss } : {}),
  }
}

function sectionsDoc(): PageDoc {
  const doc = emptyPageDoc('Sections')
  // The page is the starter tier. A core-tier block has its own golden and stays off this page.
  doc.blocks = STARTER_BLOCKS.map((block) => {
    const id = BLOCK_IDS[block.type]
    if (!id) throw new Error(`Add a stable id for ${block.type} in tests/fixtures/sections-default/cases.ts`)
    // The MatchBanner sample ends on 2026-12-01 and hides itself after that day
    // when hideWhenPassed is true. Force it off so this golden does not rot.
    const sample = block.sample as Record<string, unknown>
    const props = block.type === 'MatchBanner' ? { ...sample, hideWhenPassed: false } : sample
    return { id, type: block.type, v: block.version, props }
  })
  return doc
}

const doc = sectionsDoc()

const blockCases: SectionCase[] = [
  { name: 'all-blocks-default', doc, site: sectionSite() },
  {
    name: 'all-blocks-custom-accent',
    doc,
    site: sectionSite(themeCssFromTokens({ ...DEFAULT_THEME_TOKENS, accent: '#113399' })),
  },
]

const heroSample = Hero.sample as Record<string, unknown>
const slideImage = heroSample.image

function heroPage(id: string, props: Record<string, unknown>): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id, type: 'Hero', v: 1, props }]
  return doc
}

/** One page per hero mode. The image case is the old sample, so its hero matches all-blocks. */
export const HERO_MODE_CASES: SectionCase[] = [
  { name: 'hero-image', doc: heroPage('b_hero', heroSample), site: sectionSite() },
  {
    name: 'hero-video',
    doc: heroPage('b_herovid', { ...heroSample, mode: 'video', video: SAMPLE_VIDEO_ID }),
    site: sectionSite(),
  },
  {
    name: 'hero-image-carousel',
    doc: heroPage('b_heroimgc', {
      ...heroSample,
      mode: 'image-carousel',
      slides: [
        { image: slideImage, heading: 'A warm bed tonight', subheading: 'Blankets for every kennel.' },
        { image: slideImage, heading: 'Food and treatment' },
      ],
    }),
    site: sectionSite(),
  },
  {
    name: 'hero-video-carousel',
    doc: heroPage('b_herovidc', {
      ...heroSample,
      mode: 'video-carousel',
      slides: [
        { image: slideImage, video: SAMPLE_VIDEO_ID, heading: 'A warm bed tonight', subheading: 'Blankets for every kennel.' },
        { image: slideImage, video: SAMPLE_VIDEO_ID, heading: 'Food and treatment' },
      ],
    }),
    site: sectionSite(),
  },
]

/** One page per non-cover layout and tone. Cover stays in the mode fixtures. */
export const HERO_LAYOUT_CASES: SectionCase[] = [
  { name: 'hero-split-primary', doc: heroPage('b_herosplitp', { ...heroSample, layout: 'split', tone: 'primary' }), site: sectionSite() },
  { name: 'hero-split-neutral', doc: heroPage('b_herosplitn', { ...heroSample, layout: 'split', tone: 'neutral', eyebrow: 'Winter appeal' }), site: sectionSite() },
  {
    name: 'hero-split-accent',
    doc: heroPage('b_herosplita', { ...heroSample, layout: 'split', tone: 'accent', secondary: { label: 'Our work', href: '/our-work' } }),
    site: sectionSite(),
  },
  {
    name: 'hero-text-primary',
    doc: heroPage('b_herotextp', { heading: heroSample.heading, subheading: heroSample.subheading, layout: 'text', tone: 'primary' }),
    site: sectionSite(),
  },
  {
    name: 'hero-text-neutral',
    doc: heroPage('b_herotextn', { heading: heroSample.heading, subheading: heroSample.subheading, layout: 'text', tone: 'neutral', cta: heroSample.cta }),
    site: sectionSite(),
  },
  {
    name: 'hero-text-accent',
    doc: heroPage('b_herotexta', {
      heading: heroSample.heading,
      subheading: heroSample.subheading,
      layout: 'text',
      tone: 'accent',
      eyebrow: 'This season',
      cta: heroSample.cta,
      secondary: { label: 'Our work', href: '/our-work' },
    }),
    site: sectionSite(),
  },
]

const cardImage = { media: SAMPLE_MEDIA_ID, alt: 'A rescued puppy wrapped in a blanket' }
const cardPair = [
  { title: 'Adopt', text: 'Give a rescued animal a home.', image: cardImage, link: { label: 'See how', href: '/adopt' } },
  { title: 'Volunteer', text: 'Spend time with animals in our care.', image: cardImage, link: { label: 'Join us', href: '/volunteer' } },
]

function cardPage(id: string, props: Record<string, unknown>): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id, type: 'CardGrid', v: 1, props }]
  return doc
}

/** One page per card layout and column count. The all-blocks sample stays the boxed grid with no layout props. */
export const CARD_LAYOUT_CASES: SectionCase[] = [
  { name: 'cards-2', doc: cardPage('b_cards2', { heading: 'Ways to help', layout: 'cards', columns: '2', cards: cardPair }), site: sectionSite() },
  { name: 'cards-3', doc: cardPage('b_cards3', { heading: 'Ways to help', layout: 'cards', columns: '3', cards: cardPair }), site: sectionSite() },
  { name: 'cards-4', doc: cardPage('b_cards4', { heading: 'Ways to help', layout: 'cards', columns: '4', cards: cardPair }), site: sectionSite() },
  { name: 'cards-plain', doc: cardPage('b_plain', { heading: 'Our services', layout: 'plain', cards: cardPair }), site: sectionSite() },
  { name: 'cards-plain-2', doc: cardPage('b_plain2', { heading: 'Our services', layout: 'plain', columns: '2', cards: cardPair }), site: sectionSite() },
  { name: 'cards-plain-4', doc: cardPage('b_plain4', { heading: 'Our services', layout: 'plain', columns: '4', cards: cardPair }), site: sectionSite() },
  { name: 'cards-overlay', doc: cardPage('b_overlay', { heading: 'Projects', layout: 'overlay', cards: cardPair }), site: sectionSite() },
  { name: 'cards-overlay-2', doc: cardPage('b_overlay2', { heading: 'Projects', layout: 'overlay', columns: '2', cards: cardPair }), site: sectionSite() },
  { name: 'cards-overlay-4', doc: cardPage('b_overlay4', { heading: 'Projects', layout: 'overlay', columns: '4', cards: cardPair }), site: sectionSite() },
  { name: 'cards-rows', doc: cardPage('b_rows', { heading: 'News', layout: 'rows', columns: '4', cards: cardPair }), site: sectionSite() },
  { name: 'cards-label', doc: cardPage('b_cardslabel', { heading: "What's on", layout: 'cards', cards: [{ ...cardPair[0], label: '12 March' }, cardPair[1]] }), site: sectionSite() },
  { name: 'cards-rows-label', doc: cardPage('b_rowslabel', { heading: 'News', layout: 'rows', cards: [{ ...cardPair[0], label: '12 March' }, { ...cardPair[1], label: 'Care' }] }), site: sectionSite() },
]

function darkQuotePage(): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{
    id: 'b_darkquote',
    type: 'Quote',
    v: 1,
    props: { text: 'They gave him a second chance.', attribution: 'A volunteer', background: 'dark' },
  }]
  return doc
}

/** One dark section, so the generated sheet is in the golden and a page without it stays identical. */
export const DARK_SECTION_CASES: SectionCase[] = [
  { name: 'dark-section', doc: darkQuotePage(), site: sectionSite() },
]

const statItems = [
  { value: '1,000+', label: 'animals treated each month' },
  { value: '48', label: 'volunteers on the rota' },
  { value: '12', label: 'years of rescue' },
]

function statsPage(id: string, props: Record<string, unknown>): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id, type: 'Stats', v: 1, props }]
  return doc
}

/** One page per numbers layout. The all-blocks sample stays the boxed row with no layout prop. */
export const STATS_LAYOUT_CASES: SectionCase[] = [
  { name: 'stats-boxes', doc: statsPage('b_statsboxes', { heading: 'This year so far', layout: 'boxes', items: statItems }), site: sectionSite() },
  { name: 'stats-plain', doc: statsPage('b_statsplain', { heading: 'This year so far', layout: 'plain', items: statItems }), site: sectionSite() },
  { name: 'stats-band', doc: statsPage('b_statsband', { heading: 'This year so far', layout: 'band', items: statItems }), site: sectionSite() },
]

const teamPeople = [
  {
    name: 'Alex',
    role: 'Coordinator',
    bio: 'Opens the door on weekday afternoons.',
    photo: { media: SAMPLE_MEDIA_ID, alt: 'Alex at the door' },
    link: { label: 'Write to Alex', href: 'mailto:alex@example.org' },
  },
  { name: 'Sam', role: 'Volunteer', bio: 'Packs bags after a delivery.' },
]

function teamPage(id: string, layout: 'list' | 'names'): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{
    id,
    type: 'Team',
    v: 1,
    props: { heading: 'The team', intro: 'The people who keep the doors open.', layout, people: teamPeople },
  }]
  return doc
}

/** List and names. The grid is the default and stays out of the all-blocks page. */
export const TEAM_LAYOUT_CASES: SectionCase[] = [
  { name: 'team-list', doc: teamPage('b_teamlist', 'list'), site: sectionSite() },
  { name: 'team-names', doc: teamPage('b_teamnames', 'names'), site: sectionSite() },
]

const sampleQuote = (quote: string, name: string, role?: string) => ({
  quote,
  name,
  ...(role ? { role } : {}),
})

function quotesPage(id: string, props: Record<string, unknown>): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id, type: 'Testimonials', v: 1, props }]
  return doc
}

/** Feature and strip only. The cards default is covered by unit tests and stays out of the all-blocks golden. */
export const TESTIMONIAL_CASES: SectionCase[] = [
  {
    name: 'quotes-feature',
    doc: quotesPage('b_quotesfeat', {
      heading: 'In their words',
      layout: 'feature',
      items: [sampleQuote('Sample quote. Replace this with a real quote you have permission to use.', 'Sample name', 'Sample role')],
    }),
    site: sectionSite(),
  },
  {
    name: 'quotes-strip',
    doc: quotesPage('b_quotestrip', {
      heading: 'In their words',
      layout: 'strip',
      items: [
        sampleQuote('Sample quote. Replace this with a real quote you have permission to use.', 'Sample name', 'Sample role'),
        sampleQuote('Another sample quote. Replace this with a real quote you have permission to use.', 'Sample name', 'Sample role'),
      ],
    }),
    site: sectionSite(),
  },
]

const stepItems = [
  { when: 'Day one', title: 'Get in touch', text: 'Tell us what you need.', link: { label: 'Write to us', href: '/contact' } },
  { title: 'We reply', text: 'You hear back with the next step.' },
  { when: 'The week after', title: 'We meet', text: 'We agree what happens next.' },
]

function timelinePage(id: string, props: Record<string, unknown>): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id, type: 'Timeline', v: 1, props }]
  return doc
}

/** One page per timeline layout. Timeline is not in the all-blocks golden. */
export const TIMELINE_LAYOUT_CASES: SectionCase[] = [
  { name: 'timeline-steps', doc: timelinePage('b_tlsteps', { heading: 'How it works', layout: 'steps', items: stepItems }), site: sectionSite() },
  {
    name: 'timeline-milestones',
    doc: timelinePage('b_tlmiles', {
      heading: 'A short history',
      layout: 'milestones',
      items: [
        { when: '2014', title: 'The shelter opened', text: 'Twelve kennels on the high street.' },
        { when: '2019', title: 'The clinic', text: 'A vet on site, three days a week.' },
        { title: 'Today', text: 'The work continues.' },
      ],
    }),
    site: sectionSite(),
  },
  {
    name: 'timeline-agenda',
    doc: timelinePage('b_tlagenda', {
      heading: 'The day',
      layout: 'agenda',
      items: [
        { when: '09:30', title: 'Doors', text: 'The hall opens.' },
        { when: '10:00', title: 'Talk', text: 'A short introduction.' },
        { when: '11:30', title: 'Close', text: 'The hall clears.' },
      ],
    }),
    site: sectionSite(),
  },
]

const ctaCopy = {
  heading: 'Help us this winter',
  text: 'Every blanket and meal is paid for by people like you.',
  button: { label: 'Donate', href: '#donate' },
  tone: 'accent' as const,
}

function ctaPage(id: string, props: Record<string, unknown>): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id, type: 'CallToAction', v: 1, props }]
  return doc
}

/** One page per call to action layout. The all-blocks sample stays the centred band with no layout prop. */
export const CTA_LAYOUT_CASES: SectionCase[] = [
  { name: 'cta-band', doc: ctaPage('b_ctaband', { ...ctaCopy, layout: 'band' }), site: sectionSite() },
  { name: 'cta-split', doc: ctaPage('b_ctasplit', { ...ctaCopy, layout: 'split' }), site: sectionSite() },
  { name: 'cta-panel', doc: ctaPage('b_ctapanel', { ...ctaCopy, layout: 'panel' }), site: sectionSite() },
]

const galleryImages = [
  { media: SAMPLE_MEDIA_ID, alt: 'A dog resting after treatment' },
  { media: SAMPLE_MEDIA_ID, alt: 'A puppy in a blanket' },
  { media: SAMPLE_MEDIA_ID, alt: 'A kennel in the morning' },
]

function galleryPage(id: string, layout: 'grid' | 'mosaic' | 'columns'): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id, type: 'Gallery', v: 1, props: { heading: 'Rescued this month', layout, images: galleryImages } }]
  return doc
}

/** One page per gallery layout. The all-blocks sample stays the square grid with no layout prop. */
export const GALLERY_LAYOUT_CASES: SectionCase[] = [
  { name: 'gallery-grid', doc: galleryPage('b_gallerygrid', 'grid'), site: sectionSite() },
  { name: 'gallery-mosaic', doc: galleryPage('b_gallerymosaic', 'mosaic'), site: sectionSite() },
  { name: 'gallery-columns', doc: galleryPage('b_gallerycols', 'columns'), site: sectionSite() },
]

function textImagePage(id: string, props: Record<string, unknown>): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id, type: 'TextAndImage', v: 1, props }]
  return doc
}

const textImageSample = TextAndImage.sample as Record<string, unknown>

/** One page per text-and-image style. The all-blocks sample stays contained, with no style prop. */
export const TEXT_IMAGE_STYLE_CASES: SectionCase[] = [
  { name: 'text-image-contained', doc: textImagePage('b_ticontained', { ...textImageSample, style: 'contained' }), site: sectionSite() },
  { name: 'text-image-bleed', doc: textImagePage('b_tibleed', { ...textImageSample, style: 'bleed' }), site: sectionSite() },
  { name: 'text-image-overlap', doc: textImagePage('b_tioverlap', { ...textImageSample, style: 'overlap' }), site: sectionSite() },
]

const planItems = [
  { name: 'Consultation', price: '£120 including VAT', period: 'an hour', note: 'Weekdays' },
  { name: 'Retainer', price: '£49 a month', tag: 'Most booked', highlight: true, features: ['One return visit'], cta: { label: 'Book', href: '/contact' } },
]

const listItems = [
  { name: 'Consultation', price: '£120 including VAT', period: 'an hour' },
  { name: 'Follow-up', price: '£75 including VAT' },
  { name: 'Letter', price: '£40 including VAT', note: 'Posted the same week' },
]

function pricingPage(id: string, props: Record<string, unknown>): PageDoc {
  const doc = emptyPageDoc('Sections')
  doc.blocks = [{ id, type: 'Pricing', v: 1, props }]
  return doc
}

/** One page per pricing layout. Pricing is not in the all-blocks golden. */
export const PRICING_CASES: SectionCase[] = [
  { name: 'pricing-plans', doc: pricingPage('b_priceplans', { heading: 'Fees', intro: 'Prices as given.', layout: 'plans', items: planItems }), site: sectionSite() },
  { name: 'pricing-list', doc: pricingPage('b_pricelist', { heading: 'Fees', layout: 'list', items: listItems }), site: sectionSite() },
]

/** Cover options. The default cover stays in the mode fixtures. */
export const HERO_OPTION_CASES: SectionCase[] = [
  {
    name: 'hero-stack-run-in',
    doc: heroPage('b_herostack', {
      ...heroSample,
      heading: 'Street animals need our protection.',
      subheading: 'Help them today.',
      phone: 'stack',
      ink: 'dark',
      headline: 'run-in',
      tone: 'neutral',
      size: 'photo',
    }),
    site: sectionSite(),
  },
  {
    name: 'hero-inset-pair',
    doc: heroPage('b_heroinset', {
      ...heroSample,
      heading: 'Every year we rescue more than 15,000 injured animals.',
      subheading: 'Our mission is to rescue street animals.',
      frame: 'inset',
      headline: 'pair',
      tone: 'neutral',
      phone: 'stack',
    }),
    site: sectionSite(),
  },
  {
    name: 'hero-panel-card',
    doc: heroPage('b_heropanel', {
      ...heroSample,
      heading: 'Sign up for our newsletter',
      subheading: 'News from the shelter, once a month.',
      panel: 'card',
      phone: 'stack',
      ink: 'dark',
      align: 'start',
      place: 'center',
      tone: 'neutral',
      size: 'medium',
    }),
    site: sectionSite(),
  },
]

export const SECTION_CASES: SectionCase[] = [...blockCases, ...HERO_MODE_CASES, ...HERO_LAYOUT_CASES, ...HERO_OPTION_CASES, ...CARD_LAYOUT_CASES, ...DARK_SECTION_CASES, ...STATS_LAYOUT_CASES, ...TEAM_LAYOUT_CASES, ...TESTIMONIAL_CASES, ...TIMELINE_LAYOUT_CASES, ...CTA_LAYOUT_CASES, ...GALLERY_LAYOUT_CASES, ...TEXT_IMAGE_STYLE_CASES, ...PRICING_CASES]

// Core block library. Each block sets `tier`. See STARTER_BLOCKS below and docs/03-block-model.md#starter-blocks-mvp.
// Sample media and embed ids are fixed placeholders used only by tests and seeds.
import { z } from 'zod'
import { richTextDoc, richTextFromParagraphs } from '../richtext'
import { safeHref } from '../richtext'
import { sanitizeBadgeHtml } from '../badge-html'
import { columnsBlock } from './columns'
import { propFields, type PropField } from './fields'

export type { PropField }

/** Prop catalogue for one block: path, type, example and a one-line meaning. */
export function blockPropFields(def: { props: object; sample?: unknown }): PropField[] {
  return propFields(def.props, def.sample)
}
import { defineBlock as declareBlock, embedId, imageRef, linkRef, mediaId, sectionBackground, text, tone, type BlockDefinition, type BlockTier } from './define'
import { pageListPropsSchema } from '../page-lists'
import { stripePaymentLink } from '../stripe-links'
import { INSTANT_PATTERN } from '../thermometer'
import { CARD_COLUMNS, CARD_LAYOUTS, CTA_LAYOUTS, FAQ_LAYOUTS, GALLERY_LAYOUTS, HERO_LAYOUTS, HERO_SIZES, PRICING_LAYOUTS, SECTION_SPACES, STATS_LAYOUTS, TEAM_LAYOUTS, TESTIMONIAL_LAYOUTS, TEXT_IMAGE_STYLES, TIMELINE_LAYOUTS } from '../theme-css'
import { HERO_ALIGNS, HERO_FRAMES, HERO_HEADLINES, HERO_INKS, HERO_PANELS, HERO_PHONES, HERO_PLACES } from '../hero-options'

/** A core block has to declare `tier`. A plugin block calls `defineBlock` in `define.ts` and omits it. */
function defineBlock<TProps extends z.ZodObject>(def: BlockDefinition<TProps> & { tier: BlockTier }): BlockDefinition<TProps> & { tier: BlockTier } {
  declareBlock(def)
  return def
}

export const SAMPLE_MEDIA_ID = 'med_00000000000000000000000001'
export const SAMPLE_VIDEO_ID = 'med_00000000000000000000000002'
export const SAMPLE_EMBED_ID = 'emb_00000000000000000000000001'

const sampleImage = { media: SAMPLE_MEDIA_ID, alt: 'A rescued puppy wrapped in a blanket' }


const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Use a date like 2026-12-01.' })
const isoInstant = z.string().regex(INSTANT_PATTERN, { message: 'Use a date and time like 2026-12-02T04:59:59Z.' })
const moneyAmount = z
  .number()
  .nonnegative({ message: 'Use a number that is zero or more.' })
  .max(1_000_000_000, { message: 'That amount is too large.' })
const donorCount = z
  .number()
  .int({ message: 'Use a whole number of donors.' })
  .nonnegative({ message: 'Use a number that is zero or more.' })
  .max(100_000_000, { message: 'That number of donors is too large.' })

const badgeHtml = z
  .string()
  .trim()
  .max(4000, { message: 'Keep the badge snippet under 4,000 characters.' })
  .refine((value) => value.length === 0 || sanitizeBadgeHtml(value).html.length > 0, {
    message: 'This badge snippet could not be used. Use a logo, or a script from a known organisation such as Charity Navigator, Candid or TripAdvisor.',
  })

const heroSlide = z
  .object({
    image: imageRef.optional(),
    video: mediaId.optional(),
    heading: text({ max: 80 }),
    subheading: text({ max: 160 }),
  })
  .strict()

/** The full film behind a video hero: opened by the visitor, with controls and a transcript. */
const videoFilm = z
  .object({
    video: mediaId,
    label: text({ max: 60 }),
    transcript: text({ max: 4000 }),
  })
  .strict()

export const Hero = defineBlock({
  type: 'Hero',
  version: 1,
  label: 'Hero',
  category: 'Headers',
  tier: 'starter',
  ai: {
    purpose: 'The opening of the page: headline, a short supporting line, and usually a button. The photo is part of a cover or split opening, and left out for a text opening.',
    useWhen: 'Almost every page, especially campaigns, home and stories. Use cover for a campaign photo, split when the words should sit beside a photo, and text when the page should open on a statement with no photo.',
    pairsWith: ['MatchBanner', 'CallToAction', 'DonationEmbed'],
    avoidWhen: 'The page already has a hero or a video hero. Do not stack two openings. Do not use the same layout as the section just before this one.',
    fields: 'heading (required, the promise of the page), subheading, optional eyebrow (a short label above the heading), optional cta and optional secondary button, tone from the brand pack, optional size (short, medium, tall, full or photo; left out, the theme decides). photo follows the picture on a wide screen, still as a min-height so a long heading never clips. layout is cover, split or text. cover is the default: a full-bleed photo with the heading on it. Use cover for a campaign or the home page. The eyebrow and the second button are drawn on a cover photo, a cover video and a cover carousel. split puts the heading beside the photo. Use split for a service, an about page or a venue. text has no photo. Use text for a short inner page or a statement, and omit the photo only then. On split and text, tone colours the band: primary is the page background, neutral is the warm band, accent is the accent colour with its text colour. On a cover, tone paints the band when phone is stack or photo, or when frame is inset; otherwise tone is stored and not drawn. Cover options, all optional: phone is overlay (words on the photo, the default), stack (below 700px the words sit on the tone band above the photo) or photo (below 700px the photo sits above the words). ink is light (today, with the shade) or dark (no shade, with a soft backing so the words stay readable). align is start, center or end, inside the content width. place is bottom, center or top. panel is none or card (a solid card behind the words). headline is lines (today), run-in (heading and subheading read as one sentence; the heading stays the h1) or pair (heading and subheading side by side from 700px). frame is bleed or inset (the content width, with the site margin). Split and text draw headline; they do not draw phone, ink, align, place, panel, frame, mode, video, poster or slides. Frame the photo with its focal point in the media library, not with CSS. On cover, mode is one of four: single photo, single video, photo carousel, or video carousel. Single photo uses the image. Single video uses a poster, a video id, and the photo. Slides need a real photo, and a video carousel slide needs a video from the library. Size applies to every layout, including a carousel; photo is for a still cover. Do not stack a Hero and a VideoHero. Do not invent statistics.',
    good: {
      note: 'A clear promise, a supporting line, a real photo with alt text, and a button that jumps to the donation form.',
      props: { heading: 'Keep them warm this winter', subheading: 'Your gift pays for blankets, food and treatment.', image: sampleImage, cta: { label: 'Donate now', href: '#donate' } },
    },
    bad: {
      note: 'A second hero under the first, or a headline that invents a live statistic.',
      props: { heading: "We've already saved 10,000 dogs this week", subheading: 'Join the movement.' },
    },
  },
  props: z
    .object({
      heading: text({ max: 80, required: true }),
      subheading: text({ max: 160 }),
      /** A short label above the heading. */
      eyebrow: text({ max: 40 }),
      /** Required for cover and split. Omitted only when layout is text. */
      image: imageRef.optional(),
      cta: linkRef.optional(),
      /** A second button, after the main one. */
      secondary: linkRef.optional(),
      tone: tone.default('primary'),
      /** cover is the full-bleed photo. split puts the text beside the photo. text has no photo. */
      layout: z.enum(HERO_LAYOUTS).default('cover'),
      mode: z.enum(['image', 'video', 'image-carousel', 'video-carousel']).default('image'),
      video: mediaId.optional(),
      poster: imageRef.optional(),
      slides: z.array(heroSlide).max(8).optional(),
      /** Height: short, medium, tall, full screen, or photo. Left out, the theme decides. */
      size: z.enum(HERO_SIZES).optional(),
      /** Below 700px: overlay keeps words on the photo; stack puts words above; photo puts the photo first. */
      phone: z.enum(HERO_PHONES).optional(),
      /** Light text with the shade, or dark text with no shade. */
      ink: z.enum(HERO_INKS).optional(),
      /** Where the words sit across the content width. */
      align: z.enum(HERO_ALIGNS).optional(),
      /** Where the words sit down the photo. */
      place: z.enum(HERO_PLACES).optional(),
      /** A solid card behind the words. */
      panel: z.enum(HERO_PANELS).optional(),
      /** lines keeps heading then subheading. run-in reads as one sentence. pair sits them side by side. */
      headline: z.enum(HERO_HEADLINES).optional(),
      /** bleed is full width. inset uses the content width and the site margin. */
      frame: z.enum(HERO_FRAMES).optional(),
    })
    .strict()
    .superRefine((value, ctx) => {
      if (value.layout !== 'text' && !value.image) {
        ctx.addIssue({ code: 'custom', path: ['image'], message: 'Add a photo.' })
      }
      // Photo, video and carousel checks belong to the cover. Split and text ignore mode.
      if (value.layout !== 'cover') return
      if (value.mode === 'video' && !value.video) {
        ctx.addIssue({ code: 'custom', path: ['video'], message: 'Add a video for video mode.' })
      }
      if (value.mode !== 'image-carousel' && value.mode !== 'video-carousel') return
      const slides = value.slides ?? []
      if (slides.length < 2) {
        ctx.addIssue({ code: 'custom', path: ['slides'], message: 'Add at least two slides.' })
        return
      }
      slides.forEach((slide, index) => {
        if (value.mode === 'image-carousel' && !slide.image) {
          ctx.addIssue({ code: 'custom', path: ['slides', index, 'image'], message: 'Add a photo on this slide.' })
        }
        if (value.mode === 'video-carousel' && !slide.video) {
          ctx.addIssue({ code: 'custom', path: ['slides', index, 'video'], message: 'Add a video on this slide.' })
        }
      })
    }),
  imageSlots: {
    image: { width: 1280, height: 720 },
    poster: { width: 1280, height: 720 },
    'slides.image': { width: 1280, height: 720 },
  },
  headingProps: ['heading'],
  sample: { heading: 'Keep them warm this winter', subheading: 'Your gift pays for blankets, food and treatment.', image: sampleImage, cta: { label: 'Donate now', href: '#donate' } },
})


export const VideoHero = defineBlock({
  type: 'VideoHero',
  version: 1,
  label: 'Video hero',
  category: 'Headers',
  tier: 'starter',
  ai: {
    purpose: 'A hero that uses a short looping video instead of a still photo.',
    useWhen: 'A muted video and a poster frame are already in the library.',
    pairsWith: ['CallToAction', 'DonationEmbed'],
    avoidWhen: 'There is no video, or a still hero will do.',
    fields: 'heading, subheading, poster image, video id, optional cta. This is the single clip. Several clips belong on Hero. An eyebrow, a second button or a height belong on Hero, including a cover set to video. This section refuses those fields. Optional film: a longer cut with sound (film.video), a button label (film.label) and a transcript (film.transcript); visitors open it with a button, it never plays by itself.',
    good: {
      note: 'A short muted clip already in the library, with a still poster and the same clear ask as a still hero.',
      props: { heading: 'Keep them warm this winter', subheading: 'Your gift pays for blankets, food and treatment.', poster: sampleImage, video: SAMPLE_VIDEO_ID, cta: { label: 'Donate now', href: '#donate' } },
    },
    bad: {
      note: 'Choosing a video hero when there is no video, or stacking it under a still Hero.',
      props: { heading: 'Watch our work', subheading: 'A film will be added later.' },
    },
  },
  props: z
    .object({
      heading: text({ max: 80, required: true }),
      subheading: text({ max: 160 }),
      poster: imageRef,
      video: mediaId,
      cta: linkRef.optional(),
      tone: tone.default('primary'),
      /** A longer cut with sound, opened by a button (never autoplayed), with a transcript. */
      film: videoFilm.optional(),
    })
    .strict(),
  imageSlots: { poster: { width: 1280, height: 720 } },
  headingProps: ['heading'],
  sample: { heading: 'Keep them warm this winter', subheading: 'Your gift pays for blankets, food and treatment.', poster: sampleImage, video: SAMPLE_VIDEO_ID, cta: { label: 'Donate now', href: '#donate' } },
})

export const RichText = defineBlock({
  type: 'RichText',
  version: 1,
  label: 'Text',
  category: 'Text',
  tier: 'starter',
  ai: {
    purpose: 'The main written section — story, explanation or details.',
    useWhen: 'You need body copy that is not tied to a photo layout.',
    pairsWith: ['TextAndImage', 'Quote', 'StoryBeforeAfter'],
    avoidWhen: 'The copy is only a short ask (use CallToAction) or a list of gift amounts (use ImpactTiers).',
    fields: 'content as rich text. Do not invent figures; mark unknowns as placeholders.',
    good: {
      note: 'A short, factual story or explanation, with unknowns marked rather than invented.',
      props: { content: richTextFromParagraphs(['Every night this winter, injured street animals need a warm, safe place to recover.', 'Your gift pays for blankets, food and treatment while they heal.']) },
    },
    bad: {
      note: 'A wall of gift amounts (use ImpactTiers), or copy that invents totals and quotes.',
      props: { content: richTextFromParagraphs(['Give £10, £25 or £50. We have already raised £1 million this month.']) },
    },
  },
  props: z.object({ content: richTextDoc, background: sectionBackground }).strict(),
  sample: { content: richTextFromParagraphs(['Every night this winter, injured street animals need a warm, safe place to recover.']) },
})

export const TextAndImage = defineBlock({
  type: 'TextAndImage',
  version: 1,
  label: 'Text and image',
  category: 'Text',
  tier: 'starter',
  ai: {
    purpose: 'A section of copy beside a photograph.',
    useWhen: 'A short story or explanation with one supporting image. contained keeps the photo in the column, bleed runs it to the screen edge, overlap puts the copy on a card over the photo.',
    pairsWith: ['Hero', 'Quote', 'CallToAction'],
    avoidWhen: 'It is a true before-and-after rescue (use StoryBeforeAfter) or a set of photos (use Gallery). Do not use the same style as the section just before this one.',
    fields: 'heading, content, image with alt, layout (image-left or image-right). style is contained (the photo stays in the column, the default), bleed (the photo runs to the edge of the screen, for a studio or a place) or overlap (the copy sits on a card over the photo; the card uses the surface colour and the ink colour).',
    good: {
      note: 'One supporting photograph beside a short explanation.',
      props: { heading: 'How your gift helps', content: richTextFromParagraphs(['Blankets, food and treatment for animals in our care.']), image: sampleImage },
    },
    bad: {
      note: 'Using this for a true before-and-after rescue (use StoryBeforeAfter) or for a row of photos (use Gallery).',
      props: { heading: 'Before and after', content: richTextFromParagraphs(['She arrived injured. Now she is well.']) },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      content: richTextDoc,
      image: imageRef,
      layout: z.enum(['image-left', 'image-right']).default('image-right'),
      /** contained is today's photo in the column. bleed runs it to the viewport edge. overlap puts the copy on a card. */
      style: z.enum(TEXT_IMAGE_STYLES).default('contained'),
      background: sectionBackground,
    })
    .strict(),
  imageSlots: { image: { width: 960, height: 720 } },
  headingProps: ['heading'],
  sample: { heading: 'How your gift helps', content: richTextFromParagraphs(['Blankets, food and treatment for animals in our care.']), image: sampleImage },
})

export const Image = defineBlock({
  type: 'Image',
  version: 1,
  label: 'Image',
  category: 'Media',
  tier: 'starter',
  ai: {
    purpose: 'A single photograph with an optional caption.',
    useWhen: 'One photo needs to stand on its own.',
    pairsWith: ['RichText', 'StoryBeforeAfter'],
    avoidWhen: 'You need a row of photos (Gallery) or a photo-and-copy layout (TextAndImage).',
    fields: 'image with alt text, optional caption.',
    good: {
      note: 'A single photograph with real alt text and a short caption.',
      props: { image: sampleImage, caption: 'Recovering in the hospital.' },
    },
    bad: {
      note: 'A photo with no alt text, or a single image used where a gallery or before-and-after pair belongs.',
      props: { image: { media: SAMPLE_MEDIA_ID }, caption: '' },
    },
  },
  props: z.object({ image: imageRef, caption: text({ max: 200 }), background: sectionBackground }).strict(),
  imageSlots: { image: { width: 1280, height: 853 } },
  sample: { image: sampleImage, caption: 'Recovering in the hospital.' },
})

export const Gallery = defineBlock({
  type: 'Gallery',
  version: 1,
  label: 'Gallery',
  category: 'Media',
  tier: 'starter',
  ai: {
    purpose: 'A row of photographs: a square grid, a mosaic with a large first photo, or columns that keep each photo\'s shape.',
    useWhen: 'Several photos belong together. grid for equal squares, mosaic when the first photo should be larger, columns when each photo should keep its own shape.',
    pairsWith: ['RichText', 'StoryBeforeAfter'],
    avoidWhen: 'There is only one photo, or a formal before-and-after pair. Do not use the same layout as the section just before this one.',
    fields: 'optional heading. layout is grid (square photos, the default), mosaic (square photos, and the first spans two by two) or columns (each photo keeps its own shape). images with alt text, from 2 to 24.',
    good: {
      note: 'Several related photographs, each with alt text, under a short heading.',
      props: { heading: 'Rescued this month', images: [sampleImage, { media: SAMPLE_MEDIA_ID, alt: 'A dog resting after treatment' }] },
    },
    bad: {
      note: 'A single photo, or a formal before-and-after pair presented as a gallery.',
      props: { heading: 'Before and after', images: [sampleImage] },
    },
  },
  props: z.object({
    heading: text({ max: 80 }),
    layout: z.enum(GALLERY_LAYOUTS).default('grid'),
    images: z.array(imageRef).min(2, { message: 'Add at least 2 photos.' }).max(24),
    background: sectionBackground,
  }).strict(),
  imageSlots: { images: { width: 800, height: 800 } },
  headingProps: ['heading'],
  sample: { heading: 'Rescued this month', images: [sampleImage, sampleImage] },
})

/** Add-panel heading for people, the words they said, and the logos that back the organisation. */
const PEOPLE_AND_PROOF = 'People and proof'

export const Quote = defineBlock({
  type: 'Quote',
  version: 1,
  label: 'Quote',
  category: 'Text',
  tier: 'starter',
  group: PEOPLE_AND_PROOF,
  ai: {
    purpose: 'A short quotation with attribution.',
    useWhen: 'You have a real quote from a volunteer, donor or carer.',
    pairsWith: ['StoryBeforeAfter', 'RichText'],
    avoidWhen: 'You do not have a real quote. Never invent one.',
    fields: 'text (required), optional attribution. If the quote is unknown, leave this section out or mark it as a placeholder.',
    good: {
      note: 'A real sentence, attributed to a real person, used beside a story.',
      props: { text: 'They gave him a second chance.', attribution: 'A volunteer' },
    },
    bad: {
      note: 'An invented testimonial, or a quote with no source presented as fact.',
      props: { text: 'This charity is the best I have ever supported.', attribution: 'A grateful donor' },
    },
  },
  props: z.object({ text: text({ max: 400, required: true }), attribution: text({ max: 80 }), background: sectionBackground }).strict(),
  sample: { text: 'They gave him a second chance.', attribution: 'A volunteer' },
})

export const Stats = defineBlock({
  type: 'Stats',
  version: 1,
  label: 'Numbers',
  category: 'Lists',
  tier: 'starter',
  ai: {
    purpose: 'A few headline numbers, such as animals treated: boxed tiles, large ruled numbers, or numbers on the accent colour.',
    useWhen: 'You have real, current figures you are willing to stand behind. boxes for tiles, plain for large ruled numbers, band for numbers on the accent colour.',
    pairsWith: ['TrustStrip', 'ImpactTiers'],
    avoidWhen: 'The figures are unknown, out of date or guesses. Never invent live totals. Do not use the same layout as the section just before this one.',
    fields: 'optional heading. layout is boxes (tiles, the default), plain (large numbers with a rule between them and no boxes, for a charity or a practice) or band (the section is the accent colour and the numbers are the accent text colour, for a venue). Up to four items, value then label. Use TBC or [placeholder] when a figure is not known.',
    good: {
      note: 'A small set of figures the charity will stand behind, or clearly marked as TBC.',
      props: { heading: 'This year so far', items: [{ value: '1,000+', label: 'animals treated each month' }] },
    },
    bad: {
      note: 'Invented or out-of-date headline numbers presented as live totals.',
      props: { items: [{ value: '1 million', label: 'lives changed this week' }] },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      /** boxes is today's tiles. plain is large ruled numbers. band is the accent colour with its text colour. */
      layout: z.enum(STATS_LAYOUTS).default('boxes'),
      items: z
        .array(z.object({ value: text({ max: 12, required: true }), label: text({ max: 60, required: true }) }).strict())
        .min(1)
        .max(4, { message: 'Show at most 4 numbers.' }),
      background: sectionBackground,
    })
    .strict(),
  headingProps: ['heading'],
  sample: { items: [{ value: '1,000+', label: 'animals treated each month' }] },
})

export const CardGrid = defineBlock({
  type: 'CardGrid',
  version: 1,
  label: 'Cards',
  category: 'Lists',
  tier: 'starter',
  ai: {
    purpose: 'A set of short cards: boxed destinations, services without boxes, photos with words on them, or a list of news and events.',
    useWhen: 'You want several equal options, services, projects or dated items. cards for boxed destinations, plain for services, overlay for projects and stories, rows for news and events.',
    pairsWith: ['Hero', 'CallToAction'],
    avoidWhen: 'The items are gift amounts (use ImpactTiers) or questions (use FAQ). Do not use the same layout as the section just before this one.',
    fields: 'optional heading. layout is cards (boxed, the default, equal destinations), plain (no boxes, for services), overlay (words on the photo; every card needs a photo; for projects and stories) or rows (a list with rules, for news and events). columns is 2 (large), 3 (usual; leave it out) or 4 (dense). Columns apply to cards, plain and overlay, not rows. Each card has a title, optional text, optional image and optional link, and an optional label of words (a date or a category, under 40 characters), not a colour.',
    good: {
      note: 'Equal destinations or ways to help, each with a short explanation.',
      props: { heading: 'Ways to help', cards: [{ title: 'Adopt', text: 'Give a rescued animal a home.' }, { title: 'Volunteer', text: 'Spend time with animals in our care.' }] },
    },
    bad: {
      note: 'Cards that are only gift amounts with no outcome (use ImpactTiers), or a list of questions (use FAQ).',
      props: { cards: [{ title: '₹500' }, { title: '₹2,000' }, { title: '₹5,000' }] },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      /** cards is the boxed grid. plain has no boxes. overlay puts the words on the photo. rows is a list. */
      layout: z.enum(CARD_LAYOUTS).default('cards'),
      /** 2, 3 or 4 columns. Left out, or 3, is today's grid. Rows stay one column. */
      columns: z.enum(CARD_COLUMNS).optional(),
      cards: z
        .array(
          z
            .object({
              title: text({ max: 80, required: true }),
              /** A date or a category. Words, not a colour. */
              label: text({ max: 40 }),
              text: text({ max: 240 }),
              image: imageRef.optional(),
              link: linkRef.optional(),
            })
            .strict(),
        )
        .min(1)
        .max(12),
      background: sectionBackground,
    })
    .strict()
    .superRefine((value, ctx) => {
      if (value.layout !== 'overlay') return
      value.cards.forEach((card, index) => {
        if (!card.image) {
          ctx.addIssue({
            code: 'custom',
            path: ['cards', index, 'image'],
            message: 'Add a photo on every card for the overlay layout.',
          })
        }
      })
    }),
  imageSlots: { 'cards.image': { width: 640, height: 480 } },
  headingProps: ['heading'],
  // The photo is the shared sample image, so a layout default such as overlay still passes when it is laid over this sample.
  sample: { cards: [{ title: 'Adopt', text: 'Give a rescued animal a home.', image: sampleImage }] },
})

export const PageList = defineBlock({
  type: 'PageList',
  version: 1,
  label: 'Page list',
  category: 'Lists',
  tier: 'core',
  ai: {
    purpose: 'A list of pages from a folder, a page type, or a hand-picked set. The cards are the pages, filled in when the page is published.',
    useWhen: 'The person wants the latest posts, upcoming events, or a chosen set that stays in step with those pages.',
    pairsWith: ['Hero', 'CallToAction'],
    avoidWhen: 'The cards are not pages. Use Cards when the words are written on the block itself.',
    fields: 'optional heading. source is a folder path, a page type, or chosen page ids. sort is newest, oldest, title, or manual (chosen pages only). limit is 1 to 24, default 6. optional tag for a folder or a page type. pins come first, each with an optional until date. upcoming keeps events on or after today. seeAll is an optional link. layout is cards, plain, overlay or rows. columns is 2, 3 or 4.',
    good: {
      note: 'The latest pages under /news.',
      props: { heading: 'Latest', source: { kind: 'folder', path: '/news' }, sort: 'newest' },
    },
    bad: {
      note: 'Hand-written cards that copy a page title. Those drift. Use Cards only when the words are not a page.',
      props: { heading: 'Latest', source: { kind: 'folder', path: '/news' }, sort: 'newest' },
    },
  },
  props: pageListPropsSchema,
  headingProps: ['heading'],
  sample: { heading: 'Latest', source: { kind: 'folder', path: '/' }, sort: 'newest' },
})

export const CallToAction = defineBlock({
  type: 'CallToAction',
  version: 1,
  label: 'Call to action',
  category: 'Calls to action',
  tier: 'starter',
  ai: {
    purpose: 'A mid-page or closing ask with a button: a centred band, a compact split, or an inset panel.',
    useWhen: 'People should donate, sign up or follow a link. On a campaign, use this as the closing ask after the donation form. band for a centred close, split for the heading beside the button, panel for an inset card.',
    pairsWith: ['DonationEmbed', 'Hero', 'ImpactTiers', 'TrustStrip'],
    avoidWhen: 'A second identical button would only repeat the form with no extra line of encouragement. Do not use the same layout as the section just before this one.',
    fields: 'heading, optional text, button label and href, tone from the brand pack. layout is band (centred, the default; leave it out and the page stays as it is), split (the heading beside the button, for a service or an about page) or panel (an inset card, for the end of a story or a prices page). The button stays 48px and the heading stays h2.',
    good: {
      note: 'A short closing ask after the donation form, pointing at the same #donate anchor.',
      props: { heading: 'Help us this winter', text: 'Every blanket and meal is paid for by people like you.', button: { label: 'Donate', href: '#donate' } },
    },
    bad: {
      note: 'Repeating the same donate button with no new line of encouragement, or using this instead of a registered donation form on a campaign.',
      props: { heading: 'Donate', button: { label: 'Donate', href: '#donate' } },
    },
  },
  props: z
    .object({
      heading: text({ max: 80, required: true }),
      /** band is today's centred band. split puts the heading beside the button. panel is an inset card. */
      layout: z.enum(CTA_LAYOUTS).default('band'),
      text: text({ max: 240 }),
      button: linkRef,
      tone: tone.default('accent'),
    })
    .strict(),
  headingProps: ['heading'],
  sample: { heading: 'Help us this winter', button: { label: 'Donate', href: '#donate' } },
})

/** A link button with the same label and address rules as other buttons, plus a primary or secondary style. */
const groupButton = linkRef
  .extend({
    style: z.enum(['primary', 'secondary']).default('primary'),
  })
  .strict()

export const ButtonGroup = defineBlock({
  type: 'ButtonGroup',
  version: 1,
  label: 'Button group',
  category: 'Calls to action',
  tier: 'core',
  ai: {
    purpose: 'One to four buttons side by side, each with its own link and style.',
    useWhen: 'The page needs two or more next steps together, such as donate and volunteer.',
    pairsWith: ['Hero', 'RichText', 'CallToAction'],
    avoidWhen: 'There is only one button. Use CallToAction for a single closing ask.',
    fields: 'Optional heading. One to four buttons, each with a label (under 40 characters), a link (https, http, mailto, tel, a site path or a #anchor) and a style of primary or secondary.',
    good: {
      note: 'Two real next steps: a primary donate button and a secondary page link.',
      props: {
        heading: 'Ways to help',
        buttons: [
          { label: 'Donate', href: '#donate' },
          { label: 'Our work', href: '/our-work', style: 'secondary' },
        ],
      },
    },
    bad: {
      note: 'A single button, which is a call to action, or several buttons that all go to the same place.',
      props: { buttons: [{ label: 'Donate', href: '#donate' }] },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      buttons: z
        .array(groupButton)
        .min(1, { message: 'Add at least one button.' })
        .max(4, { message: 'Use at most four buttons.' }),
      background: sectionBackground,
    })
    .strict(),
  headingProps: ['heading'],
  sample: {
    heading: 'Ways to help',
    buttons: [
      { label: 'Donate', href: '#donate' },
      { label: 'Our work', href: '/our-work', style: 'secondary' },
    ],
  },
})

export const FAQ = defineBlock({
  type: 'FAQ',
  version: 1,
  label: 'Questions and answers',
  category: 'Lists',
  tier: 'starter',
  ai: {
    purpose: 'Questions and answers people actually ask, as an accordion or in two columns.',
    useWhen: 'There are real questions, for example about tax, amounts or what happens next. accordion when each answer opens on its own, columns when every answer should be visible.',
    pairsWith: ['DonationEmbed', 'CallToAction'],
    avoidWhen: 'You would have to invent both the questions and the answers. Do not use the same layout as the section just before this one.',
    fields: 'optional heading. layout is accordion (questions open one at a time, the default) or columns (every answer visible, two columns from 700px). items with a question and a rich-text answer, 1 to 20.',
    good: {
      note: 'Questions people actually ask, with answers the charity can stand behind.',
      props: { heading: 'Questions people ask', items: [{ question: 'Is my gift tax deductible?', answer: richTextFromParagraphs(['Yes, in the US. We will send a receipt.']) }] },
    },
    bad: {
      note: 'Invented questions and answers, or using an FAQ as the whole campaign.',
      props: { items: [{ question: 'Why are we the best charity?', answer: richTextFromParagraphs(['Because every gift changes a million lives.']) }] },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      /** accordion is today's details list. columns shows every answer in two columns. */
      layout: z.enum(FAQ_LAYOUTS).default('accordion'),
      items: z.array(z.object({ question: text({ max: 160, required: true }), answer: richTextDoc }).strict()).min(1).max(20),
      background: sectionBackground,
    })
    .strict(),
  headingProps: ['heading'],
  sample: { items: [{ question: 'Is my gift tax deductible?', answer: richTextFromParagraphs(['Yes, in the US.']) }] },
})

export const DonationEmbed = defineBlock({
  type: 'DonationEmbed',
  version: 1,
  label: 'Donation form',
  category: 'Embeds',
  tier: 'starter',
  ai: {
    purpose: 'The registered donation form on the page: Virtuous CRM or Virtuous Raise.',
    useWhen: 'The page should take a gift, and a CRM or Raise form is already registered under Forms and embeds. Pick the provider that matches the product the organisation uses.',
    pairsWith: ['ImpactTiers', 'DonationProgress', 'MatchBanner', 'CallToAction', 'TrustStrip'],
    avoidWhen: 'No form is registered — use a CallToAction that links to donate instead. Never paste embed code. Do not register a Raise form as Virtuous CRM, or a CRM form as Raise. A Raise lead form belongs in an Embed section.',
    fields: 'embed id from the registered list, optional heading, anchor (usually donate), optional currency symbol for the preview amounts (match the page, for example £). Raise reads projectCode and other documented params from the page URL.',
    good: {
      note: 'The registered donation form, anchored at #donate, placed after the story and amounts.',
      props: { heading: 'Give now', embed: SAMPLE_EMBED_ID, anchor: 'donate' },
    },
    bad: {
      note: 'Pasting raw embed code, or adding a donation form when none is registered — use a CallToAction link instead.',
      props: { heading: 'Paste this iframe', anchor: 'donate' },
    },
  },
  props: z
    .object({
      embed: embedId,
      heading: text({ max: 80 }),
      anchor: z.string().regex(/^[a-z][a-z0-9-]{0,40}$/, { message: 'Use lower-case letters, numbers and dashes.' }).default('donate'),
      /** Symbol on the amounts shown while the form loads, to match the page (for example £). Default: the form's own, else $. */
      currency: z.string().trim().max(4, { message: 'Keep this under 4 characters.' }).optional(),
      background: sectionBackground,
    })
    .strict(),
  headingProps: ['heading'],
  clientJs: true,
  sample: { embed: SAMPLE_EMBED_ID, anchor: 'donate' },
})

export const Embed = defineBlock({
  type: 'Embed',
  version: 1,
  label: 'Embed (video, map, form)',
  category: 'Embeds',
  tier: 'starter',
  ai: {
    purpose: 'A registered third-party embed that is not the donation form: YouTube, Vimeo, Google Maps, Calendly, Mailchimp, Eventbrite, Tally, Google Forms, a Virtuous Raise lead form, or a generic https iframe.',
    useWhen: 'One of those is already registered under Forms and embeds. A Raise newsletter or other sign-up is a lead form and belongs here.',
    pairsWith: ['RichText'],
    avoidWhen: 'It is a donation form (use DonationEmbed), or you would have to paste raw code.',
    fields: 'embed id, title.',
    good: {
      note: 'A registered volunteer form, talk or map, labelled clearly.',
      props: { embed: SAMPLE_EMBED_ID, title: 'Volunteer sign-up form' },
    },
    bad: {
      note: 'Using this for the donation form (use DonationEmbed), or pasting raw third-party code.',
      props: { title: 'Donation form' },
    },
  },
  props: z.object({ embed: embedId, title: text({ max: 120, required: true }), background: sectionBackground }).strict(),
  clientJs: true,
  sample: { embed: SAMPLE_EMBED_ID, title: 'Volunteer sign-up form' },
})


export const ImpactTiers = defineBlock({
  type: 'ImpactTiers',
  version: 1,
  label: 'Impact tiers',
  category: 'Calls to action',
  tier: 'starter',
  ai: {
    purpose: 'Suggested gift amounts and what each one covers.',
    useWhen: 'Campaigns and evergreen donation pages that suggest amounts.',
    pairsWith: ['DonationEmbed', 'DonationProgress', 'CallToAction'],
    avoidWhen: 'You would present invented impact claims as fact. Use placeholders until the real amounts are known.',
    fields: 'heading, intro, optional eyebrow, layout (grid or picker; grid is the default card row), items (amount, title, explanation, optional frequency once/monthly/quarterly/annually, optional image), optional other-amount line and cta.',
    good: {
      note: 'Each amount has a title and a concrete outcome. Unknown figures are marked as examples, not live claims.',
      props: {
        heading: 'What your gift can do',
        intro: 'These are example amounts — replace them with the appeal\'s real figures before review.',
        items: [
          { amount: '₹500', title: 'A warm meal', explanation: 'Helps feed an animal in our care for a day.' },
          { amount: '₹2,000', title: 'Urgent treatment', explanation: 'Goes towards pain relief and a first medical check.' },
          { amount: '₹5,000', title: 'A hospital day', explanation: 'Helps cover a day of inpatient care and food.' },
        ],
        otherAmount: 'Or give a different amount',
        cta: { label: 'Donate now', href: '#donate' },
      },
    },
    bad: {
      note: 'Bare amounts with no outcomes, or invented impact claims presented as fact.',
      props: { heading: 'Give', items: [{ amount: '₹500' }, { amount: '₹2,000' }, { amount: '₹5,000' }] },
    },
  },
  props: z
    .object({
      eyebrow: text({ max: 40 }),
      heading: text({ max: 80 }),
      intro: text({ max: 240 }),
      layout: z.enum(['grid', 'picker']).default('grid'),
      items: z
        .array(
          z
            .object({
              amount: text({ max: 24, required: true }),
              title: text({ max: 80 }),
              explanation: text({ max: 200 }),
              frequency: z.enum(['once', 'monthly', 'quarterly', 'annually']).optional(),
              image: imageRef.optional(),
            })
            .strict(),
        )
        .min(1, { message: 'Add at least one amount.' })
        .max(8, { message: 'Show at most 8 amounts.' }),
      otherAmount: text({ max: 80 }),
      cta: linkRef.optional(),
      background: sectionBackground,
    })
    .strict(),
  imageSlots: { 'items.image': { width: 640, height: 480 } },
  headingProps: ['heading'],
  sample: {
    heading: 'What your gift can do',
    intro: 'These are example amounts for this demo, not a live appeal.',
    items: [
      { amount: '₹500', title: 'A warm meal', explanation: 'Helps feed an animal in our care for a day.' },
      { amount: '₹2,000', title: 'Urgent treatment', explanation: 'Goes towards pain relief and a first medical check.' },
      { amount: '₹5,000', title: 'A hospital day', explanation: 'Helps cover a day of inpatient care and food.' },
    ],
    otherAmount: 'Or give a different amount',
    cta: { label: 'Donate now', href: '#donate' },
  },
})

export const DonationProgress = defineBlock({
  type: 'DonationProgress',
  version: 1,
  label: 'Donation progress',
  category: 'Calls to action',
  tier: 'starter',
  ai: {
    purpose: 'A progress bar towards a campaign goal.',
    useWhen: 'The campaign has a real goal, or you can clearly mark the raised and goal figures as placeholders.',
    pairsWith: ['MatchBanner', 'ImpactTiers', 'DonationEmbed'],
    avoidWhen: 'There is no goal and no plan to add one. Never present sample totals as live figures.',
    fields: 'heading, raised, goal, currency, label, optional endDate and matchLine, optional cta. Use TBC when the real numbers are unknown.',
    good: {
      note: 'A real goal and a raised figure, or both clearly marked as TBC / sample — never presented as live totals unless they are.',
      props: {
        heading: 'Winter appeal progress',
        raised: 'TBC',
        goal: 'TBC',
        currency: '₹',
        label: 'raised so far',
        endDate: '2026-12-13',
        matchLine: 'Replace these figures before review. Do not publish sample totals as live.',
        cta: { label: 'Give now', href: '#donate' },
      },
    },
    bad: {
      note: 'A progress bar with a raised amount and no goal, or sample totals written as if they were live.',
      props: { heading: 'Progress', raised: '87,400', currency: '₹', label: 'already raised' },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      raised: text({ max: 24, required: true }),
      goal: text({ max: 24, required: true }),
      currency: text({ max: 8 }),
      label: text({ max: 80 }),
      endDate: isoDate.optional(),
      matchLine: text({ max: 160 }),
      cta: linkRef.optional(),
      background: sectionBackground,
    })
    .strict(),
  headingProps: ['heading'],
  sample: {
    heading: 'Winter appeal progress',
    raised: '87,400',
    goal: '2,50,000',
    currency: '₹',
    label: 'raised so far (sample figures for this demo)',
    endDate: '2026-12-13',
    matchLine: 'Sample campaign only — not live totals.',
    cta: { label: 'Give now', href: '#donate' },
  },
})

export const MatchBanner = defineBlock({
  type: 'MatchBanner',
  version: 1,
  label: 'Match or countdown',
  category: 'Calls to action',
  tier: 'starter',
  ai: {
    purpose: 'A match offer or a countdown to a deadline, for example Giving Tuesday.',
    useWhen: 'There is a confirmed match, deadline or event date, or the plan is keeping a placeholder to fill in.',
    pairsWith: ['DonationProgress', 'DonationEmbed', 'Hero'],
    avoidWhen: 'The person has said there is no deadline or match. Never invent a match offer.',
    fields: 'message, optional endDate, matchLine, tone, hideWhenPassed, optional cta.',
    good: {
      note: 'A confirmed deadline or match, or a clearly marked placeholder the editor will fill in.',
      props: {
        message: 'Gifts received by 1 December will be matched, pound for pound, up to the posted cap.',
        endDate: '2026-12-01',
        matchLine: 'Replace with the confirmed match wording before review.',
        tone: 'neutral',
        hideWhenPassed: true,
        cta: { label: 'Donate now', href: '#donate' },
      },
    },
    bad: {
      note: 'An invented match offer, or a countdown when the person has said there is no deadline.',
      props: { message: 'A generous donor will double every gift, forever.', hideWhenPassed: false },
    },
  },
  props: z
    .object({
      message: text({ max: 200, required: true }),
      endDate: isoDate.optional(),
      matchLine: text({ max: 160 }),
      tone: tone.default('neutral'),
      hideWhenPassed: z.boolean().default(true),
      cta: linkRef.optional(),
    })
    .strict(),
  clientJs: true,
  sample: {
    message: 'A sample match: gifts in this demo are shown as doubled until Giving Tuesday.',
    endDate: '2026-12-01',
    matchLine: 'This is demonstration copy, not a live match offer.',
    tone: 'neutral',
    hideWhenPassed: true,
    cta: { label: 'Donate now', href: '#donate' },
  },
})

export const StoryBeforeAfter = defineBlock({
  type: 'StoryBeforeAfter',
  version: 1,
  label: 'Story with before and after',
  category: 'Text',
  tier: 'starter',
  ai: {
    purpose: 'A rescue or beneficiary story with before and after photographs.',
    useWhen: 'You have, or will add, a real story and a pair of photos.',
    pairsWith: ['Quote', 'DonationEmbed', 'TrustStrip', 'Hero'],
    avoidWhen: 'There is no story and no photos — use RichText or TextAndImage instead.',
    fields: 'eyebrow, heading, content, optional quote and attribution (only if real), before and after images and captions, optional cta.',
    good: {
      note: 'A real or clearly-sample rescue story, with a captioned before and after pair. Quotes only if they are real or marked as samples.',
      props: {
        eyebrow: 'A rescue story',
        heading: 'From the roadside to recovery',
        content: richTextFromParagraphs(['She arrived overnight, too weak to stand. After treatment and rest in the hospital, she began to eat again. Replace this sample with a real intake and recovery before publishing.']),
        quote: 'We did not know if she would make it through the night.',
        attribution: 'A hospital volunteer (sample quote)',
        before: sampleImage,
        beforeCaption: 'Before: arriving at the hospital',
        after: sampleImage,
        afterCaption: 'After: recovering in care',
        cta: { label: 'Help the next rescue', href: '#donate' },
      },
    },
    bad: {
      note: 'A fictional rescue presented as fact, a quote with no source, or only one photograph.',
      props: { heading: 'A miracle story', quote: 'This organisation saved my life instantly.' },
    },
  },
  props: z
    .object({
      eyebrow: text({ max: 80 }),
      heading: text({ max: 80 }),
      content: richTextDoc,
      quote: text({ max: 400 }),
      attribution: text({ max: 80 }),
      before: imageRef,
      beforeCaption: text({ max: 200 }),
      after: imageRef,
      afterCaption: text({ max: 200 }),
      cta: linkRef.optional(),
      background: sectionBackground,
    })
    .strict(),
  imageSlots: { before: { width: 960, height: 720 }, after: { width: 960, height: 720 } },
  headingProps: ['heading'],
  sample: {
    eyebrow: 'A rescue story',
    heading: 'From the roadside to recovery',
    content: richTextFromParagraphs(['This is a sample story for the demo, written in the voice of a rescue page. Replace it with a real animal’s intake and recovery photos before publishing a campaign.']),
    quote: 'We did not know if she would make it through the night.',
    attribution: 'A hospital volunteer (sample quote)',
    before: sampleImage,
    beforeCaption: 'Before: arriving at the hospital (sample photo)',
    after: sampleImage,
    afterCaption: 'After: recovering in care (sample photo)',
    cta: { label: 'Help the next rescue', href: '#donate' },
  },
})

export const TrustStrip = defineBlock({
  type: 'TrustStrip',
  version: 1,
  label: 'Trust marks',
  category: 'Lists',
  tier: 'starter',
  ai: {
    purpose: 'A quiet row of real trust marks, ratings or partners.',
    useWhen: 'You have genuine seals or partner logos. Group regulators separately from travel or review sites.',
    pairsWith: ['DonationEmbed', 'CallToAction', 'Stats', 'LogoCloud'],
    avoidWhen: 'You would have to invent ratings, or mix regulator badges with travel reviews in one group. A row of partner logos with no ratings belongs on LogoCloud.',
    fields: 'heading, intro, items with name, optional logo or an allow-listed badge snippet, note, href and group.',
    good: {
      note: 'Genuine seals or partner logos, grouped so regulator ratings stay separate from travel or review sites.',
      props: {
        heading: 'Give with confidence',
        intro: 'Independent marks for this organisation. Use each organisation\'s real seal before publishing.',
        items: [
          { name: 'Candid Platinum', logo: sampleImage, note: 'Guidestar / Candid seal', group: 'Rated by' },
          { name: 'Charity Navigator', logo: sampleImage, note: 'Use the organisation\'s real rating', group: 'Rated by' },
        ],
      },
    },
    bad: {
      note: 'Mixing regulator badges, travel reviews and invented star ratings in one ungrouped row.',
      props: {
        heading: 'Everyone loves us',
        items: [
          { name: 'Candid', logo: sampleImage, note: 'Platinum' },
          { name: 'TripAdvisor', logo: sampleImage, note: '5 stars' },
          { name: 'Google', logo: sampleImage, note: '4.9 stars — invented' },
        ],
      },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      intro: text({ max: 240 }),
      items: z
        .array(
          z
            .object({
              name: text({ max: 80, required: true }),
              logo: imageRef.optional(),
              note: text({ max: 120 }),
              href: safeHref.optional(),
              badgeHtml: badgeHtml.optional(),
              group: text({ max: 40 }),
            })
            .strict()
            .refine((item) => Boolean(item.logo?.media || (item.badgeHtml && item.badgeHtml.trim())), {
              message: 'Add a logo or a badge snippet.',
            }),
        )
        .min(1, { message: 'Add at least one mark.' })
        .max(8, { message: 'Show at most 8 marks.' }),
      background: sectionBackground,
    })
    .strict(),
  headingProps: ['heading'],
  sample: {
    heading: 'Trusted by donors',
    items: [
      { name: 'Candid Platinum', logo: sampleImage },
      { name: 'Charity Navigator', logo: sampleImage },
    ],
  },
})

export const MatchThermometer = defineBlock({
  type: 'MatchThermometer',
  version: 1,
  label: 'Match thermometer',
  category: 'Calls to action',
  tier: 'starter',
  clientJs: true,
  ai: {
    purpose: 'A match-fund thermometer: gifts raised, the match, a goal, and a countdown.',
    useWhen: 'A campaign has a real goal, a match cap, and a deadline, or you can mark the figures as examples to replace.',
    pairsWith: ['DonationEmbed', 'ImpactTiers', 'MatchBanner', 'CallToAction'],
    avoidWhen: 'There is no match and no goal. Never present sample totals as live figures.',
    fields: 'eyebrow, heading, intro, currency, goal, raised, matched, donors, matchCap, optional matchUsed (otherwise the smaller of matched and matchCap), endsAt as an ISO instant, endLabel, optional countdownHeading, cta, optional note.',
    good: {
      note: 'The appeal sample figures, with a note that they must be replaced with the real totals before review.',
      props: {
        eyebrow: 'Giving Tuesday 2026',
        heading: 'Every gift doubled for street animals',
        intro: 'Until the match fund runs out, every dollar you give is matched. Watch the thermometer fill as the community comes together.',
        currency: '$',
        goal: 60000,
        raised: 14400,
        matched: 14400,
        donors: 412,
        matchCap: 20000,
        endsAt: '2026-12-02T04:59:59.000Z',
        endLabel: 'Tuesday 1 Dec 2026, 11:59 pm US Eastern',
        countdownHeading: 'Giving Tuesday ends in',
        cta: { label: 'Donate: double your gift', href: '#donate' },
        note: 'Your $50 becomes $100 for injured street animals.',
      },
    },
    bad: {
      note: 'Invented totals presented as if they were live, with no sign they are examples.',
      props: {
        heading: 'We have already raised this',
        goal: 1000000,
        raised: 999999,
        matched: 999999,
        donors: 50000,
        matchCap: 1000000,
        endsAt: '2099-01-01T00:00:00Z',
        endLabel: 'Forever',
        cta: { label: 'Give', href: '#donate' },
      },
    },
  },
  props: z
    .object({
      eyebrow: text({ max: 40 }),
      heading: text({ max: 80 }),
      intro: text({ max: 240 }),
      currency: z.string().trim().max(4, { message: 'Keep this under 4 characters.' }).default('$'),
      goal: moneyAmount,
      raised: moneyAmount,
      matched: moneyAmount,
      donors: donorCount,
      matchCap: moneyAmount,
      matchUsed: moneyAmount.optional(),
      endsAt: isoInstant,
      endLabel: text({ max: 120, required: true }),
      countdownHeading: text({ max: 80 }),
      cta: linkRef.optional(),
      note: text({ max: 160 }),
      background: sectionBackground,
    })
    .strict(),
  headingProps: ['heading'],
  sample: {
    eyebrow: 'Giving Tuesday 2026',
    heading: 'Every gift doubled for street animals',
    intro: 'Until the match fund runs out, every dollar you give is matched. Watch the thermometer fill as the community comes together.',
    currency: '$',
    goal: 60000,
    raised: 14400,
    matched: 14400,
    donors: 412,
    matchCap: 20000,
    endsAt: '2026-12-02T04:59:59.000Z',
    endLabel: 'Tuesday 1 Dec 2026, 11:59 pm US Eastern',
    countdownHeading: 'Giving Tuesday ends in',
    cta: { label: 'Donate: double your gift', href: '#donate' },
    note: 'Your $50 becomes $100 for injured street animals.',
  },
})

export const ContactDetails = defineBlock({
  type: 'ContactDetails',
  version: 1,
  label: 'Contact details',
  category: 'Lists',
  tier: 'starter',
  ai: {
    purpose: 'Where to find the charity: address, phone, email and opening hours.',
    useWhen: 'Visitors need to visit, call or email, for example on a contact or visit page.',
    pairsWith: ['CallToAction', 'FAQ', 'Embed'],
    avoidWhen: 'The page already shows contact details, for example in the footer, and has nothing new to add.',
    fields: 'optional heading, address, phone, email and a list of opening-hours rows, each with a day and hours.',
    good: {
      note: 'Real contact details and hours people can act on.',
      props: { heading: 'Visit us', address: '12 High Street, Anytown AB1 2CD', phone: '01234 567890', email: 'hello@example.org', hours: [{ day: 'Monday to Friday', hours: '9am to 5pm' }, { day: 'Saturday', hours: '10am to 2pm' }, { day: 'Sunday', hours: 'Closed' }] },
    },
    bad: {
      note: 'Invented details, or hours with no way to contact the charity.',
      props: { hours: [{ day: 'Someday', hours: 'Whenever' }] },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      address: text({ max: 500 }),
      phone: text({ max: 30 }),
      email: z.email({ message: 'Use a valid email address.' }).optional(),
      hours: z.array(z.object({ day: text({ max: 40, required: true }), hours: text({ max: 80, required: true }) }).strict()).min(1, { message: 'Add at least one row of opening hours, or leave them out.' }).max(14, { message: 'Show at most 14 rows of opening hours.' }).optional(),
      background: sectionBackground,
    })
    .strict(),
  headingProps: ['heading'],
  sample: { heading: 'Visit us', address: '12 High Street, Anytown AB1 2CD', phone: '01234 567890', email: 'hello@example.org', hours: [{ day: 'Monday to Friday', hours: '9am to 5pm' }, { day: 'Saturday', hours: '10am to 2pm' }, { day: 'Sunday', hours: 'Closed' }] },
})

const logoImage = z
  .object({
    media: mediaId,
    alt: z.string().trim().min(1, { message: 'Add alt text for this logo.' }).max(250, { message: 'Keep alt text under 250 characters.' }),
  })
  .strict()

/** A row or grid of supporter or partner logos. Alt text is required; the link is optional. */
export const LogoCloud = defineBlock({
  type: 'LogoCloud',
  version: 1,
  label: 'Logo cloud',
  category: 'Media',
  tier: 'starter',
  group: PEOPLE_AND_PROOF,
  ai: {
    purpose: 'A row or grid of real supporter or partner logos.',
    useWhen: 'You have genuine logos in the media library, each with a name for alt text.',
    pairsWith: ['TrustStrip', 'CallToAction', 'Hero'],
    avoidWhen: 'You would have to invent partners, or the marks are regulator seals and ratings (use TrustStrip).',
    fields: 'optional heading, logos (at least two: logo media id and required alt text, optional href), optional greyscale. Leave greyscale out to keep the original colours.',
    good: {
      note: 'Real partner logos from the library, each named in alt text, with a link only where one exists.',
      props: {
        heading: 'Our partners',
        greyscale: true,
        logos: [
          { logo: { media: SAMPLE_MEDIA_ID, alt: 'Northwind Rescue' } },
          { logo: { media: SAMPLE_MEDIA_ID, alt: 'Harbour Animal Hospital' }, href: 'https://example.org' },
        ],
      },
    },
    bad: {
      note: 'Invented partners, or logos with no alt text.',
      props: { heading: 'Everyone supports us', logos: [{ logo: { media: SAMPLE_MEDIA_ID } }, { logo: { media: SAMPLE_MEDIA_ID, alt: '' } }] },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      logos: z
        .array(
          z
            .object({
              logo: logoImage,
              href: safeHref.optional(),
            })
            .strict(),
        )
        .min(2, { message: 'Add at least 2 logos.' })
        .max(16, { message: 'Show at most 16 logos.' }),
      greyscale: z.boolean().optional(),
      background: sectionBackground,
    })
    .strict(),
  imageSlots: { 'logos.logo': { width: 320, height: 160 } },
  headingProps: ['heading'],
  sample: {
    heading: 'Our partners',
    greyscale: true,
    logos: [
      { logo: { media: SAMPLE_MEDIA_ID, alt: 'Northwind Rescue' } },
      { logo: { media: SAMPLE_MEDIA_ID, alt: 'Harbour Animal Hospital' }, href: 'https://example.org' },
    ],
  },
})

const testimonialItem = z
  .object({
    quote: text({ max: 400, required: true }),
    name: text({ max: 60, required: true }),
    role: text({ max: 80 }),
    photo: imageRef.optional(),
  })
  .strict()

/** Real quotes, with permission. The official testimonials plugin stays a separate type and is marked superseded. */
export const Testimonials = defineBlock({
  type: 'Testimonials',
  version: 1,
  label: 'Testimonials',
  category: 'Text',
  tier: 'core',
  group: PEOPLE_AND_PROOF,
  ai: {
    purpose: 'Quotes from real people, with their names.',
    useWhen: 'You have real quotes and permission to publish them. cards for a grid, feature for one large quote, strip for a row.',
    pairsWith: ['StoryBeforeAfter', 'Quote', 'RichText'],
    avoidWhen: 'You do not have a real quote. Never invent a quote or a name. The official testimonials plugin is superseded by this section. The recipe convert-plugin-section copies an existing plugin section into this one.',
    fields: 'optional heading. layout is cards (a grid, the default), feature (exactly one quote) or strip (a wrapping row). One to nine items. Each item is a quote of up to 400 characters, a name of up to 60, an optional role of up to 80, and an optional photo. Real quotes only, with permission. Never invent a quote or a name.',
    good: {
      note: 'A real quote, used with permission, next to the name of the person who said it.',
      props: {
        heading: 'In their words',
        items: [{ quote: 'Sample quote. Replace this with a real quote you have permission to publish.', name: 'Sample name', role: 'Sample role' }],
      },
    },
    bad: {
      note: 'An invented quote, or a name that is not a real person.',
      props: { layout: 'feature', items: [{ quote: 'This charity changed my life.', name: 'Alex Morgan' }, { quote: 'I tell everyone to give.', name: 'Sam Lee' }] },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      /** cards is a grid. feature is one large quote. strip is a wrapping row. */
      layout: z.enum(TESTIMONIAL_LAYOUTS).default('cards'),
      items: z.array(testimonialItem).min(1, { message: 'Add at least one quote.' }).max(9, { message: 'Show at most 9 quotes.' }),
      background: sectionBackground,
    })
    .strict()
    .superRefine((value, ctx) => {
      if (value.layout === 'feature' && value.items.length > 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['items'],
          message: 'Feature shows one quote; use cards for more',
        })
      }
    }),
  imageSlots: { 'items.photo': { width: 320, height: 320 } },
  headingProps: ['heading'],
  sample: {
    heading: 'In their words',
    items: [{ quote: 'Sample quote. Replace this with a real quote you have permission to publish.', name: 'Sample name', role: 'Sample role' }],
  },
})

const timelineItem = z
  .object({
    when: text({ max: 40 }),
    title: text({ max: 80, required: true }),
    text: text({ max: 280 }),
    link: linkRef.optional(),
  })
  .strict()

/** An ordered list: numbered steps, a line of milestones, or agenda rows. */
export const Timeline = defineBlock({
  type: 'Timeline',
  version: 1,
  label: 'Timeline',
  category: 'Lists',
  tier: 'core',
  ai: {
    purpose: 'An ordered list of steps, milestones or a programme the person has already described.',
    useWhen: 'The person has given the steps, the dates or the programme. steps for how it works, milestones for a history, agenda for the order of a day.',
    pairsWith: ['Hero', 'RichText', 'CallToAction', 'FAQ'],
    avoidWhen: 'You would have to invent a date or an event. Never invent one. Do not use the same layout as the section just before this one.',
    fields: 'optional heading. layout is steps (numbered, the default, for how it works), milestones (a line, for a history) or agenda (rows, for a programme). Each item has a title, an optional when (a date or a time the person gave, under 40 characters), optional text (under 280) and an optional link. Steps and milestones take 2 to 12 items. Agenda takes 2 to 24. Leave when out when the person gave no date.',
    good: {
      note: 'Steps the person described. A date is included only where they gave one.',
      props: {
        heading: 'How it works',
        layout: 'steps',
        items: [
          { title: 'Get in touch', text: 'Tell us what you need.' },
          { when: 'The next working day', title: 'We reply', text: 'You hear back with the next step.' },
        ],
      },
    },
    bad: {
      note: 'A history with dates the person never gave.',
      props: {
        layout: 'milestones',
        heading: 'Our story',
        items: [
          { when: '1998', title: 'Founded' },
          { when: '2012', title: 'National award' },
        ],
      },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      /** steps is numbered. milestones is a line of dates. agenda is programme rows. */
      layout: z.enum(TIMELINE_LAYOUTS).default('steps'),
      items: z
        .array(timelineItem)
        .min(2, { message: 'Add at least 2 items.' })
        .max(24, { message: 'Show at most 24 items.' }),
      background: sectionBackground,
    })
    .strict()
    .superRefine((value, ctx) => {
      if (value.layout === 'agenda' || value.items.length <= 12) return
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message: 'Show at most 12 items. Agenda can show 24.',
      })
    }),
  headingProps: ['heading'],
  sample: {
    heading: 'How it works',
    items: [
      { title: 'Get in touch', text: 'Tell us what you need.' },
      { title: 'We reply', text: 'You hear back with the next step.' },
    ],
  },
})

const stripeTier = z
  .object({
    amount: text({ max: 24, required: true }),
    impact: text({ max: 200, required: true }),
    href: stripePaymentLink,
  })
  .strict()

const PLACEHOLDER_PAYMENT_LINK = 'https://buy.stripe.com/test_00000000000000'
const PLACEHOLDER_DONATE_LINK = 'https://donate.stripe.com/test_00000000000000'

/** Links to the owner's Stripe Payment Links. No API, no keys, no script. */
export const StripeDonation = defineBlock({
  type: 'StripeDonation',
  version: 1,
  label: 'Stripe donation',
  category: 'Calls to action',
  tier: 'core',
  ai: {
    purpose: 'Gift amounts that link to the owner’s own Stripe Payment Links.',
    useWhen: 'The person has Stripe Payment Links (test or live) and wants donors to give on Stripe. One link per amount. Use this instead of DonationEmbed when there is no registered form.',
    pairsWith: ['ImpactTiers', 'DonationEmbed', 'CallToAction', 'TrustStrip'],
    avoidWhen: 'There are no Payment Links yet, or the person wants Skewstone to take the payment. Never invent a URL, never paste a secret key, and never use a link that is not on buy.stripe.com or donate.stripe.com.',
    fields: 'heading, intro, currency symbol, tiers (1 to 6: amount label, what the gift does, Payment Link URL), optional other amount (a customer-chooses-price Payment Link), optional monthly tiers (subscription Payment Links), optional small print, optional prefillClientReference (adds the page address as client_reference_id).',
    good: {
      note: 'Each amount has a real outcome and a placeholder Payment Link the editor will replace with the organisation’s own link.',
      props: {
        heading: 'Give today',
        intro: 'Each amount opens a Stripe checkout. Replace the sample links with this organisation’s Payment Links before publishing.',
        currency: '$',
        tiers: [
          { amount: '25', impact: 'Feeds one animal in care for a day.', href: PLACEHOLDER_PAYMENT_LINK },
          { amount: '50', impact: 'Covers a first medical check.', href: 'https://buy.stripe.com/test_00000000000001' },
        ],
        other: { label: 'Other amount', href: PLACEHOLDER_DONATE_LINK },
        smallPrint: 'Payments are handled by Stripe.',
      },
    },
    bad: {
      note: 'A link that is not a Stripe Payment Link, or amounts with no outcome and no real link.',
      props: { heading: 'Give', tiers: [{ amount: '25', impact: 'Something good.', href: 'https://example.org/pay' }] },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      intro: text({ max: 240 }),
      currency: z.string().trim().max(4, { message: 'Keep this under 4 characters.' }).default('$'),
      tiers: z.array(stripeTier).min(1, { message: 'Add at least one amount.' }).max(6, { message: 'Show at most 6 amounts.' }),
      other: z
        .object({
          label: text({ max: 80, required: true }),
          href: stripePaymentLink,
        })
        .strict()
        .optional(),
      monthly: z.array(stripeTier).min(1, { message: 'Add at least one monthly amount.' }).max(6, { message: 'Show at most 6 monthly amounts.' }).optional(),
      smallPrint: text({ max: 200 }),
      prefillClientReference: z.boolean().optional(),
      background: sectionBackground,
    })
    .strict(),
  headingProps: ['heading'],
  sample: {
    heading: 'Give today',
    intro: 'These links are samples. Replace them with this organisation’s own Stripe Payment Links.',
    currency: '$',
    tiers: [
      { amount: '25', impact: 'Feeds one animal in care for a day.', href: PLACEHOLDER_PAYMENT_LINK },
      { amount: '50', impact: 'Covers a first medical check.', href: 'https://buy.stripe.com/test_00000000000001' },
    ],
    other: { label: 'Other amount', href: PLACEHOLDER_DONATE_LINK },
    smallPrint: 'Payments are handled by Stripe.',
  },
})

/** No-nanny G3: raw HTML and scripts. Rendered only when Settings › Checks and code › Allow custom HTML is on. */
export const CustomHtml = defineBlock({
  type: 'CustomHtml',
  version: 1,
  label: 'Custom HTML',
  category: 'Embeds',
  tier: 'core',
  ai: {
    purpose: 'Raw HTML or a script snippet the person pasted, such as a third-party widget.',
    useWhen: 'The person gives you embed code and custom HTML is turned on for this site.',
    pairsWith: ['RichText'],
    avoidWhen: 'A core section or a registered embed does the job, or custom HTML is turned off. Never write code the person did not give you.',
    fields: 'html (the exact snippet), optional label for editors.',
    good: { note: 'The exact widget code the person pasted, labelled.', props: { html: '<div id="widget"></div><script src="https://widgets.example.org/w.js" defer></script>', label: 'Volunteer widget' } },
    bad: { note: 'Hand-written layout HTML that a core section already covers.', props: { html: '<h2>About us</h2><p>We help animals.</p>' } },
  },
  props: z
    .object({
      html: z.string().max(20_000, { message: 'Keep this under 20,000 characters.' }).refine((v) => v.trim().length > 0, { message: 'Paste some HTML.' }),
      label: text({ max: 80 }),
      background: sectionBackground,
    })
    .strict(),
  sample: { html: '<p>Hello from custom HTML.</p>' },
})

const sectionSpace = z.enum(SECTION_SPACES).default('medium')

export const Divider = defineBlock({
  type: 'Divider',
  version: 1,
  label: 'Divider',
  category: 'Text',
  tier: 'core',
  ai: {
    purpose: 'A horizontal rule that marks a break between neighbouring sections.',
    useWhen: 'Two sections need a visible line between them.',
    pairsWith: ['RichText', 'Quote'],
    avoidWhen: 'You only want empty space, with no line. Use Spacer. Do not stack a divider on a spacer.',
    fields: 'space is small, medium or large. Small is one --space, medium is two, large is --section-y. There is no pixel height.',
    good: { note: 'A medium rule between a story and a quote.', props: { space: 'medium' } },
    bad: { note: 'A height in pixels, or a line where a blank gap was asked for.', props: { space: 'large' } },
  },
  props: z.object({ space: sectionSpace }).strict(),
  sample: { space: 'medium' },
})

export const Spacer = defineBlock({
  type: 'Spacer',
  version: 1,
  label: 'Spacer',
  category: 'Text',
  tier: 'core',
  ai: {
    purpose: 'Empty vertical space between sections, with no line and nothing to read.',
    useWhen: 'Neighbouring sections need more air than the theme already gives them.',
    pairsWith: ['Hero', 'CallToAction'],
    avoidWhen: 'You want a visible line. Use Divider. Do not invent a pixel height, and do not stack several large spacers.',
    fields: 'space is small, medium or large, from the theme scale: --space, twice --space, or --section-y.',
    good: { note: 'A small gap before a closing ask.', props: { space: 'small' } },
    bad: { note: 'Several large spacers in a row, or a height written in pixels.', props: { space: 'large' } },
  },
  props: z.object({ space: sectionSpace }).strict(),
  sample: { space: 'small' },
})

export const Team = defineBlock({
  type: 'Team',
  version: 1,
  label: 'Team',
  category: 'Lists',
  tier: 'core',
  group: PEOPLE_AND_PROOF,
  ai: {
    purpose: 'A list of real people, with photos and short bios or as names only.',
    useWhen: 'The person named real people to show: staff on a grid, a short directory as a list, or trustees as names.',
    avoidWhen: 'You would have to invent a person. Only include people the person named. Do not repeat this layout in the next section. The official team-grid plugin is superseded by this section. The recipe convert-plugin-section copies an existing plugin section into this one.',
    pairsWith: ['Hero', 'RichText', 'CallToAction'],
    fields: 'optional heading and introduction. layout is grid (photos, names, roles and bios; the default), list (a directory with a small photo) or names (names and roles only; photos and bios stay stored and are not shown). people is 1 to 24: name (required), optional role, optional photo, optional bio under 280 characters, optional link (the same label and address as other links). Only name real people the person named.',
    good: { props: { heading: 'The team', layout: 'grid', people: [{ name: 'Alex', role: 'Coordinator', photo: { media: SAMPLE_MEDIA_ID, alt: 'Alex at the door' } }] }, note: 'Real people the person named, each with the role they actually have.' },
    bad: { props: { people: [{ name: '' }] }, note: 'Invented names, or a person with no name.' },
  },
  props: z.object({
    heading: text({ max: 80 }),
    intro: text({ max: 240 }),
    layout: z.enum(TEAM_LAYOUTS).default('grid'),
    people: z.array(z.object({
      name: text({ max: 80, required: true }),
      role: text({ max: 80 }),
      photo: imageRef.optional(),
      bio: text({ max: 280 }),
      link: linkRef.optional(),
    }).strict()).min(1, 'Add at least one person.').max(24, 'Show at most 24 people.'),
    background: sectionBackground,
  }).strict(),
  imageSlots: { 'people.photo': { width: 640, height: 640 } },
  headingProps: ['heading'],
  sample: {
    heading: 'The team',
    intro: 'Replace these names with the real people.',
    people: [
      { name: 'Alex', role: 'Coordinator', bio: 'Opens the door on weekday afternoons.', photo: { media: SAMPLE_MEDIA_ID, alt: 'Alex at the door' } },
      { name: 'Sam', role: 'Volunteer', bio: 'Packs bags after a delivery.' },
    ],
  },
})

const priceItem = z
  .object({
    name: text({ max: 80, required: true }),
    /** The person's own words. No currency conversion and no rounding. */
    price: text({ max: 24, required: true }),
    period: text({ max: 24 }),
    note: text({ max: 160 }),
    features: z.array(text({ max: 80, required: true })).max(8, { message: 'Show at most 8 features.' }).optional(),
    cta: linkRef.optional(),
    highlight: z.boolean().optional(),
    tag: text({ max: 24 }),
  })
  .strict()

/** Prices the person supplied, as a few plans or as a list. Text only: no currency logic and no money data source. */
export const Pricing = defineBlock({
  type: 'Pricing',
  version: 1,
  label: 'Pricing',
  category: 'Lists',
  tier: 'core',
  ai: {
    purpose: 'Prices the person gave, as a few comparable plans or as a longer price list.',
    useWhen: 'The person has given you the prices. plans for a few comparable offers, such as a practice or venue hire. list for a longer price list. Copy each price exactly.',
    pairsWith: ['FAQ', 'CallToAction', 'ContactDetails'],
    avoidWhen: 'You would have to invent, round or reword a price, including its VAT wording. This is not a checkout and not a donation form. Do not use the same layout as the section just before this one.',
    fields: 'optional heading and introduction. layout is plans (up to 4, the default: comparable offers in the existing tiers grid) or list (up to 24: a price list). Each item has a name, a price (the person\'s own words, under 24 characters), an optional period, an optional note, up to 8 features, an optional button, an optional highlight and an optional tag. Copy the price exactly, including VAT wording. Do not round it and do not add a currency. A highlighted price needs a tag, because colour alone does not say which one it is. Highlight at most one plan.',
    good: {
      note: 'The prices and the VAT wording are copied exactly from what the person wrote.',
      props: {
        heading: 'Fees',
        layout: 'plans',
        items: [
          { name: 'Consultation', price: '£120 including VAT', period: 'an hour' },
          { name: 'Retainer', price: '£49 a month', tag: 'Most booked', highlight: true, cta: { label: 'Book', href: '/contact' } },
        ],
      },
    },
    bad: {
      note: 'A rounded price, or a highlight with no tag. The person said £49 including VAT.',
      props: { items: [{ name: 'Standard', price: 'About £50', highlight: true }] },
    },
  },
  props: z
    .object({
      heading: text({ max: 80 }),
      intro: text({ max: 240 }),
      /** plans is the tiers grid, up to 4. list is a price list, up to 24. */
      layout: z.enum(PRICING_LAYOUTS).default('plans'),
      items: z.array(priceItem).min(1, { message: 'Add at least one price.' }).max(24, { message: 'Show at most 24 prices.' }),
      background: sectionBackground,
    })
    .strict()
    .superRefine((value, ctx) => {
      const layout = value.layout ?? 'plans'
      if (layout === 'plans' && value.items.length > 4) {
        ctx.addIssue({ code: 'custom', path: ['items'], message: 'Show at most 4 plans.' })
      }
      const highlighted = value.items.filter((item) => item.highlight)
      if (layout === 'plans' && highlighted.length > 1) {
        ctx.addIssue({ code: 'custom', path: ['items'], message: 'Highlight at most one plan.' })
      }
      value.items.forEach((item, index) => {
        if (item.highlight && !item.tag) {
          ctx.addIssue({
            code: 'custom',
            path: ['items', index, 'tag'],
            message: 'Add a tag for the highlighted price.',
          })
        }
      })
    }),
  headingProps: ['heading'],
  sample: {
    heading: 'Fees',
    intro: 'Replace these with the prices you were given.',
    items: [
      { name: 'Consultation', price: '£120 including VAT', period: 'an hour' },
      {
        name: 'Retainer',
        price: '£49 a month',
        tag: 'Most booked',
        highlight: true,
        features: ['One return visit'],
        cta: { label: 'Book', href: '/contact' },
      },
    ],
  },
})

const Search = defineBlock({
  type: 'Search',
  version: 1,
  label: 'Search',
  category: 'Text',
  tier: 'core',
  clientJs: true,
  headingProps: ['heading'],
  props: z.object({
    heading: text({ max: 80 }),
    intro: text({ max: 240 }),
    placeholder: text({ max: 60 }),
    buttonLabel: text({ max: 30 }),
    background: sectionBackground,
  }).strict(),
  sample: {
    heading: 'Search',
    intro: 'Find a page on this site.',
    placeholder: 'Search',
    buttonLabel: 'Search',
  },
  ai: {
    purpose: 'A search box. Results are this site’s published pages, ranked in the visitor’s browser.',
    useWhen: 'The person wants visitors to search the site. Put it on the page where the results should appear.',
    pairsWith: ['RichText'],
    avoidWhen: 'Visitor search is turned off in settings. Adding this section does not create a page and does not turn search on.',
    fields: 'heading, intro, placeholder, button label, background.',
    good: { note: 'A search box on the page the person named for results.', props: { heading: 'Search', buttonLabel: 'Search' } },
    bad: { note: 'Adding a search box when the person did not ask for one, or expecting it to create a page by itself.', props: { heading: 'Search our entire organisation today' } },
  },
})

const LIBRARY = [Hero, VideoHero, RichText, TextAndImage, Image, Gallery, Quote, Stats, CardGrid, PageList, CallToAction, FAQ, DonationEmbed, Embed, ImpactTiers, DonationProgress, MatchBanner, MatchThermometer, StoryBeforeAfter, TrustStrip, ContactDetails, LogoCloud, Team, Testimonials, StripeDonation, CustomHtml, Divider, Spacer, ButtonGroup, Timeline, Pricing, columnsBlock, Search]

/** A new block sets `tier: 'core'` (it stays in the library, the Add panel and the agent catalogue, and off the all-blocks golden page so the fixture stays byte-identical). `starter` is only for a block whose sample belongs on that page, and these lists are that field. */
export const STARTER_BLOCKS = LIBRARY.filter((block) => block.tier === 'starter')
export const CORE_BLOCKS = LIBRARY

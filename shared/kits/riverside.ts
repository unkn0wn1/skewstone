// Riverside Community Pantry, the public demo's charity site. The words and photos moved here from the seed.
import { SHOWCASE_DEFAULTS, SHOWCASE_SHAPE } from '../showcase-look'
import { textDoc } from './text'

const sampleAlt = 'Sample photo for the Skewstone demo, not a real pantry volunteer.'
const unsplash = 'https://unsplash.com/license'
const pexels = 'https://www.pexels.com/license/'

const pictures = [
  { key: 'hero', file: 'scripts/demo-media/hero-delivery.webp', filename: 'pantry-delivery.webp', alt: 'Volunteers unloading donated fruit boxes from a van', credit: `Joel Muniz, Unsplash (photo-1593113598332-cd288d649433). ${unsplash}`, focal: { x: 800, y: 426 } },
  { key: 'volunteers', file: 'scripts/demo-media/volunteers-table.webp', filename: 'volunteers-table.webp', alt: 'Three adults in volunteer shirts packing aid boxes at a table', credit: `Pexels (photo 6646918). ${pexels}`, focal: { x: 800, y: 320 } },
  { key: 'visit', file: 'scripts/demo-media/volunteers-visit.webp', filename: 'volunteers-visit.webp', alt: 'Volunteers offering food and water from labelled boxes at an outdoor table', credit: `Pexels (photo 6646917). ${pexels}` },
  { key: 'meals', file: 'scripts/demo-media/meals.webp', filename: 'meals.webp', alt: 'People packing cooked meals into takeaway boxes', credit: `Pexels (photo 6995247). ${pexels}` },
  { key: 'produce', file: 'scripts/demo-media/produce.webp', filename: 'produce.webp', alt: 'Crates of fresh peppers, greens and citrus on a market shelf', credit: `Alison Marras, Unsplash (photo-1542838132-92c53300491e). ${unsplash}`, focal: { x: 700, y: 420 } },
  { key: 'greens', file: 'scripts/demo-media/greens.webp', filename: 'greens.webp', alt: 'Baskets of leafy greens on a shop counter', credit: `nrd, Unsplash (photo-1516594798947-e65505dbb29d). ${unsplash}`, focal: { x: 800, y: 587 } },
  { key: 'bread', file: 'scripts/demo-media/bread.webp', filename: 'bread.webp', alt: 'Three loaves of seeded bread on a wooden table', credit: `Wesual Click, Unsplash (photo-1509440159596-0249088772ff). ${unsplash}` },
  { key: 'market', file: 'scripts/demo-media/market.webp', filename: 'market.webp', alt: 'A colourful stall of fresh fruit and vegetables', credit: `nrd, Unsplash (photo-1488459716781-31db52582fe9). ${unsplash}`, focal: { x: 700, y: 373 } },
  { key: 'hands', file: 'scripts/demo-media/give-hands.webp', filename: 'give-hands.webp', alt: 'Open hands holding coins and a note that says make a change', credit: `Katt Yukawa, Unsplash (photo-1532629345422-7515f3d16bb6). ${unsplash}` },
  { key: 'jordan', file: 'scripts/demo-media/person-jordan.webp', filename: 'person-jordan.webp', alt: sampleAlt, credit: `Albert Dera, Unsplash (photo-1500648767791-00dcc994a43e). ${unsplash}` },
  { key: 'sam', file: 'scripts/demo-media/person-sam.webp', filename: 'person-sam.webp', alt: sampleAlt, credit: `Joseph Gonzalez, Unsplash (photo-1507003211169-0a1dd7228f2d). ${unsplash}` },
  { key: 'riley', file: 'scripts/demo-media/person-riley.webp', filename: 'person-riley.webp', alt: sampleAlt, credit: `Christopher Campbell, Unsplash (photo-1544005313-94ddf0286df2). ${unsplash}` },
  { key: 'alex', file: 'scripts/demo-media/person-alex.webp', filename: 'person-alex.webp', alt: sampleAlt, credit: `Christina @ wocintechchat.com, Unsplash (photo-1573496359142-b8d87734a5a2). ${unsplash}` },
  { key: 'logo', file: 'scripts/demo-media/logo.png', filename: 'pantry-logo.png', alt: 'Riverside Community Pantry logo', credit: 'Original monogram for the fictional Riverside Community Pantry.' },
]

function shot(key: string) {
  const picture = pictures.find((entry) => entry.key === key)
  if (!picture) throw new Error(`Missing Riverside picture ${key}.`)
  return { media: `@${key}`, alt: picture.alt }
}

const plugins = ['gift-tiers/Tiers', 'match-thermometer/Thermometer', 'testimonials/Testimonials', 'team-grid/Team']
const indexingOff = { allowIndexing: false, robotsTxt: 'User-agent: *\nDisallow: /\n' }

export const riverside = {
  key: 'riverside',
  version: 1 as const,
  label: 'Riverside Community Pantry',
  summary: 'The fictional Riverside Community Pantry from the public demo: five pages, photos, plugins and brand.',
  look: {
    brand: {
      tokens: {
        ink: '#1c2a22',
        paper: '#faf7ee',
        muted: '#56635a',
        accent: '#2c6a49',
        accentInk: '#fffdf6',
        line: '#ddd8c4',
        band: '#ece8d6',
        urgent: '#8b1e1e',
        celebrate: '#2c6a49',
        highlight: '#e3a73c',
      },
      fonts: {
        body: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        heading: '"Source Serif 4", Georgia, "Times New Roman", serif',
        hosted: ['source-serif-4'],
      },
      shape: SHOWCASE_SHAPE,
      theme: 'showcase' as const,
      menuStyle: 'simple' as const,
      customCss: ':root{--font-serif:Georgia, "Times New Roman", serif}\n',
      logo: '@logo',
    },
    header: {
      style: 'simple' as const,
      appearance: 'light' as const,
      overHero: true,
      menuKey: 'main',
      cta: { label: 'Give food', page: 'give-food', icon: 'heart' as const },
      utility: null,
    },
    footer: {
      paragraphs: ['A fictional community pantry at 18 Harbour Lane, Riverside, built for the Skewstone public demo.'],
      contact: { email: 'hello@riverside-pantry.example', phone: '01632 960 123', address: '18 Harbour Lane, Riverside' },
      social: [],
      legalMenuKey: null,
      charityNumber: null,
      appearance: 'dark' as const,
      layout: 'columns' as const,
      tagline: { lead: 'Fresh food for neighbours', accent: '' },
      contactTitle: 'Visit',
      linksTitle: 'Pages',
      linksMenuKey: 'main',
      legalText: 'A fictional charity for the Skewstone public demo. Not a real organisation.',
    },
    defaults: SHOWCASE_DEFAULTS,
  },
  content: {
    settings: { seo: indexingOff },
    plugins: 'official' as const,
    pageTypes: [
      { key: 'home', extraBlocks: plugins },
      { key: 'standard', extraBlocks: plugins },
      { key: 'campaign', extraBlocks: plugins },
      { key: 'story', extraBlocks: ['testimonials/Testimonials', 'team-grid/Team'] },
    ],
    embeds: [{ key: 'donate', provider: 'virtuous', name: 'Pantry donations', config: { formId: 'riverside-pantry-form' } }],
    media: pictures,
    menus: {
      main: [
        { label: 'Home', page: 'home' },
        { label: 'About', page: 'about' },
        { label: 'Get food', page: 'get-food' },
        { label: 'Give food', page: 'give-food' },
        { label: 'Stories', page: 'stories' },
      ],
    },
    banner: {
      enabled: true,
      message: 'This is a public Skewstone demo. The pantry is fictional.',
      link: { label: 'Edit this site', url: '@adminUrl' },
      tone: 'info' as const,
    },
    pages: [
      {
        key: 'home',
        path: '/',
        title: 'Fresh food for Riverside',
        pageType: 'home',
        seo: { description: 'Riverside Community Pantry is a fictional food pantry at 18 Harbour Lane, built to show what a Skewstone charity site looks like.' },
        sections: [
          { type: 'Hero', props: { heading: 'Fresh food for Riverside', subheading: 'The pantry team shares groceries from 18 Harbour Lane, Riverside.', image: shot('hero'), cta: { label: 'Get food', href: '/get-food' }, tone: 'primary', mode: 'image', size: 'tall' } },
          {
            type: 'Stats',
            props: {
              heading: 'A week at the pantry (sample figures)',
              layout: 'plain',
              background: 'warm',
              items: [
                { value: '40+', label: 'bags packed in a typical week' },
                { value: '12', label: 'neighbours on the volunteer rota' },
                { value: '5', label: 'weekday afternoons we are open' },
              ],
            },
          },
          {
            type: 'CardGrid',
            props: {
              heading: 'How you can take part',
              cards: [
                { title: 'Get food', text: 'Come to 18 Harbour Lane on a weekday afternoon. Bring a bag. You do not need a referral.', image: shot('produce'), link: { label: 'Opening hours', href: '/get-food' } },
                { title: 'Give food', text: 'Leave unopened tins, rice, pasta or cereal, or use the pantry form.', image: shot('hands'), link: { label: 'Ways to give', href: '/give-food' } },
                { title: 'Stories', text: 'A sample week at the pantry, written for this demo.', image: shot('meals'), link: { label: 'Read the notes', href: '/stories' } },
              ],
            },
          },
          {
            type: 'TextAndImage',
            props: {
              heading: 'A door on Harbour Lane',
              content: textDoc(['Riverside Community Pantry is a fictional charity used for the public demo.', 'The pantry team packs groceries for neighbours who need them. There is no membership fee.']),
              image: shot('volunteers'),
              layout: 'image-right',
              background: 'card',
            },
          },
          { type: 'Gallery', props: { heading: 'On the shelves this week', images: [shot('produce'), shot('greens'), shot('bread'), shot('market')] } },
          {
            type: 'testimonials/Testimonials',
            props: {
              heading: 'What neighbours say',
              items: [
                { quote: 'I was in and out in ten minutes, and nobody asked me to explain myself.', name: 'Jordan', role: 'Sample quote for this demo', photo: shot('jordan') },
                { quote: 'We leave a bag of tins by the door on a Friday. It takes no time at all.', name: 'Sam', role: 'Sample quote for this demo', photo: shot('sam') },
                { quote: 'The team packed extra fruit when I said I was cooking for my mum as well.', name: 'Riley', role: 'Sample quote for this demo', photo: shot('riley') },
              ],
            },
          },
          { type: 'CallToAction', props: { tone: 'accent', heading: 'Bring a bag if you can', text: 'The door at 18 Harbour Lane, Riverside is open on weekday afternoons.', button: { label: 'See opening hours', href: '/get-food' } } },
        ],
      },
      {
        key: 'about',
        path: '/about',
        title: 'About the pantry',
        pageType: 'standard',
        seo: { description: 'Who runs the fictional Riverside Community Pantry, and how food reaches 18 Harbour Lane. A sample page from the Skewstone demo.' },
        sections: [
          { type: 'Hero', props: { heading: 'About the pantry', subheading: 'A group of neighbours, a door on Harbour Lane, and a lot of tins.', image: shot('volunteers'), tone: 'primary', mode: 'image', size: 'medium' } },
          {
            type: 'TextAndImage',
            props: {
              heading: 'Who we are',
              content: textDoc(['The pantry team is a group of neighbours. This page does not name real people. The portraits below are sample photos for the demo.', 'Food is donated by shops and households in Riverside, then given out from 18 Harbour Lane.']),
              image: shot('visit'),
              layout: 'image-right',
              background: 'card',
            },
          },
          {
            type: 'team-grid/Team',
            props: {
              heading: 'The pantry team',
              intro: 'Sample portraits and names for the demo. These are not real volunteers.',
              people: [
                { name: 'Alex', role: 'Coordinator (sample)', bio: 'Opens the door on weekday afternoons and keeps the volunteer rota.', photo: shot('alex') },
                { name: 'Sam', role: 'Volunteer (sample)', bio: 'Packs bags and restocks the shelves after a delivery arrives.', photo: shot('sam') },
                { name: 'Jordan', role: 'Volunteer (sample)', bio: 'Meets people at the door and helps carry bags out to the street.', photo: shot('jordan') },
                { name: 'Riley', role: 'Volunteer (sample)', bio: 'Sorts donations and writes the weekly shelf list.', photo: shot('riley') },
              ],
            },
          },
          {
            type: 'FAQ',
            props: {
              heading: 'Questions people ask',
              items: [
                { question: 'Is this a real charity?', answer: textDoc(['No. Riverside Community Pantry is a fictional organisation built for the Skewstone public demo.']) },
                { question: 'Where is the pantry?', answer: textDoc(['The story is set at 18 Harbour Lane, Riverside. That address is part of the demo and is not a real drop-in.']) },
                { question: 'Can I use this layout on my own site?', answer: textDoc(['Yes. Sign in at the public demo, try the editor, then take the ideas back to your own Skewstone install.']) },
              ],
            },
          },
          { type: 'CallToAction', props: { tone: 'accent', heading: 'Come and see how it works', text: 'Weekday afternoons at 18 Harbour Lane, in this demo story.', button: { label: 'Get food', href: '/get-food' } } },
        ],
      },
      {
        key: 'get-food',
        path: '/get-food',
        title: 'Get food',
        pageType: 'standard',
        seo: { description: 'Opening times and what to bring to the fictional Riverside Community Pantry. No referral needed. A sample page from the Skewstone demo.' },
        sections: [
          { type: 'Hero', props: { heading: 'Get food', subheading: 'Weekday afternoons at 18 Harbour Lane. Bring a bag. No referral needed.', image: shot('produce'), tone: 'primary', mode: 'image', size: 'medium' } },
          {
            type: 'TextAndImage',
            props: {
              heading: 'Come as you are',
              content: textDoc(['Come to 18 Harbour Lane, Riverside. Bring a bag. You do not need a referral.', 'If the shelf you need is empty, tell the pantry team and they will note it for the next delivery.']),
              image: shot('meals'),
              layout: 'image-right',
              background: 'card',
            },
          },
          {
            type: 'FAQ',
            props: {
              heading: 'Before you visit',
              items: [
                { question: 'When is the door open?', answer: textDoc(['In this demo story, weekday afternoons. There is no live timetable.']) },
                { question: 'Do I need to book?', answer: textDoc(['No. Come along, bring a bag, and take what you need from the shelf.']) },
                { question: 'Can I take food for someone else?', answer: textDoc(['Yes. Say if you are collecting for a neighbour so the team can pack a second bag.']) },
              ],
            },
          },
          { type: 'Gallery', props: { heading: 'Typical shelves', images: [shot('produce'), shot('greens'), shot('bread')] } },
          { type: 'CallToAction', props: { tone: 'accent', heading: 'Want to give instead?', text: 'Unopened tins and dry goods can be left at the same door.', button: { label: 'Give food', href: '/give-food' } } },
        ],
      },
      {
        key: 'give-food',
        path: '/give-food',
        title: 'Give food',
        pageType: 'standard',
        seo: { description: 'Leave food at 18 Harbour Lane or give money through the pantry form. Sample amounts on a demo page built with Skewstone.' },
        sections: [
          { type: 'Hero', props: { heading: 'Give food', subheading: 'Tins on the shelf or a gift to the pantry. Both land the same week.', image: shot('greens'), cta: { label: 'Give a gift', href: '#donate' }, tone: 'primary', mode: 'image', size: 'medium' } },
          {
            type: 'TextAndImage',
            props: {
              heading: 'Two ways to give',
              content: textDoc(['Unopened tins, rice, pasta, and cereal can be left at 18 Harbour Lane, Riverside.', 'Money gifts go through the pantry form below. Skewstone does not take the payment itself. The amounts on this page are examples for the demo.']),
              image: shot('hands'),
              layout: 'image-right',
              background: 'card',
            },
          },
          {
            type: 'gift-tiers/Tiers',
            props: {
              heading: 'Ways to give (sample amounts)',
              currency: '£',
              tiers: [
                { name: 'A bag of staples', amount: '10', detail: 'Rice, pasta or cereal for a cupboard' },
                { name: 'A week of fruit', amount: '25', detail: 'Fresh produce for a household' },
                { name: 'A trolley shop', amount: '50', detail: 'A fuller shop for the Harbour Lane shelves' },
              ],
            },
          },
          { type: 'match-thermometer/Thermometer', props: { heading: 'This month’s match (sample figures)', currency: '£', raised: '3200', matched: '1600', goal: '8000' } },
          { type: 'DonationEmbed', props: { embed: '@donate', heading: 'Give to the pantry', anchor: 'donate' } },
          { type: 'CallToAction', props: { tone: 'accent', heading: 'Thank you', text: 'The pantry team puts gifts on the shelf the same week.', button: { label: 'Back to the start', href: '/' } } },
        ],
      },
      {
        key: 'stories',
        path: '/stories',
        title: 'Stories',
        pageType: 'story',
        seo: { description: 'A sample week at the fictional Riverside Community Pantry, told in photographs. A story page from the Skewstone demo.' },
        sections: [
          { type: 'Hero', props: { heading: 'Stories from the pantry', subheading: 'A sample week on Harbour Lane, told in photographs.', image: shot('market'), tone: 'primary', mode: 'image', size: 'medium' } },
          { type: 'RichText', props: { content: textDoc(['These notes are a sample week at the fictional pantry, written so the demo can show a story page, a before-and-after pair, and photographs.', 'Nothing here describes a real delivery or a real household.']) } },
          {
            type: 'StoryBeforeAfter',
            props: {
              eyebrow: 'A Tuesday morning',
              heading: 'From the van to the shelf',
              content: textDoc(['A shop around the corner sent a stack of fruit boxes before lunch. By the afternoon the same fruit was on the shelf at 18 Harbour Lane.', 'This is a sample story for the demo, not a real delivery.']),
              quote: 'We had it unpacked before the door opened.',
              attribution: 'A volunteer (sample quote)',
              before: shot('hero'),
              beforeCaption: 'Before: donated boxes arriving (sample photo)',
              after: shot('produce'),
              afterCaption: 'After: produce set out on the shelf (sample photo)',
              cta: { label: 'Give to the pantry', href: '/give-food' },
            },
          },
          {
            type: 'TextAndImage',
            props: {
              heading: 'Packed meals on a Thursday',
              content: textDoc(['Some weeks a neighbouring kitchen sends cooked meals as well as dry goods. The team labels them and gives them out the same afternoon.', 'Replace this sample with a real note before using the layout on a live site.']),
              image: shot('meals'),
              layout: 'image-left',
              background: 'card',
            },
          },
          { type: 'CallToAction', props: { tone: 'accent', heading: 'Help stock next week’s shelf', text: 'A gift of any size, or a bag of unopened food, keeps the demo story going.', button: { label: 'Give food', href: '/give-food' } } },
        ],
      },
    ],
  },
}

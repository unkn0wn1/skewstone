// Gather: a starter for a hall, a club or an event. One sample event, sample prices, sample quotes.
import { SAMPLE_FORM_ID, SAMPLE_MAP_URL } from '../embeds'
import { textDoc } from './text'

const unsplash = 'https://unsplash.com/license'
const sampleAlt = 'Sample photo, not a member of this team.'
const sampleQuote = 'Sample quote'

const pictures = [
  {
    key: 'stage',
    file: 'scripts/demo-media/gather/stage.webp',
    filename: 'stage.webp',
    alt: 'A crowd facing a stage in warm light, with one person standing above them',
    credit: `Yvette de Wit, Unsplash (photo-1470229722913-7c0e2dbbafd3). ${unsplash}`,
    focal: { x: 640, y: 280 },
  },
  {
    key: 'field',
    file: 'scripts/demo-media/gather/field.webp',
    filename: 'field.webp',
    alt: 'A crowd with hands raised while confetti falls in front of a lit stage',
    credit: `Danny Howe, Unsplash (photo-1533174072545-7a4b6ad7a6c3). ${unsplash}`,
    focal: { x: 640, y: 420 },
  },
  {
    key: 'lights',
    file: 'scripts/demo-media/gather/lights.webp',
    filename: 'lights.webp',
    alt: 'Hands raised in a crowd in front of yellow stage lights',
    credit: `Nainoa Shizuru, Unsplash (photo-1459749411175-04bf5292ceea). ${unsplash}`,
    focal: { x: 640, y: 300 },
  },
  { key: 'person-1', file: 'scripts/demo-media/gather/person-1.webp', filename: 'person-1.webp', alt: sampleAlt, credit: `Albert Dera, Unsplash (photo-1500648767791-00dcc994a43e). ${unsplash}` },
  { key: 'person-2', file: 'scripts/demo-media/gather/person-2.webp', filename: 'person-2.webp', alt: sampleAlt, credit: `Christina @ wocintechchat.com, Unsplash (photo-1573496359142-b8d87734a5a2). ${unsplash}` },
  { key: 'person-3', file: 'scripts/demo-media/gather/person-3.webp', filename: 'person-3.webp', alt: sampleAlt, credit: `Christopher Campbell, Unsplash (photo-1544005313-94ddf0286df2). ${unsplash}` },
  {
    key: 'logo',
    filename: 'gather-logo.png',
    alt: 'Gather',
    credit: 'Original wordmark for this starter kit. No third-party photograph.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160">
<rect width="320" height="160" rx="80" fill="#14141c"/>
<circle cx="80" cy="80" r="36" fill="#f0c400"/>
<rect x="136" y="58" width="140" height="18" rx="9" fill="#fffdf8"/>
<rect x="136" y="90" width="88" height="14" rx="7" fill="#2d3cff"/>
</svg>`,
  },
  {
    key: 'mark-a',
    filename: 'partner-a.png',
    alt: 'A partner',
    credit: 'Original placeholder mark. Not a real organisation.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320" viewBox="0 0 640 320">
<rect width="640" height="320" rx="28" fill="#f6f3ec"/>
<circle cx="168" cy="160" r="72" fill="#2d3cff"/>
<rect x="280" y="124" width="240" height="28" rx="14" fill="#14141c"/>
<rect x="280" y="172" width="160" height="16" rx="8" fill="#f0c400"/>
</svg>`,
  },
  {
    key: 'mark-b',
    filename: 'partner-b.png',
    alt: 'Another partner',
    credit: 'Original placeholder mark. Not a real organisation.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320" viewBox="0 0 640 320">
<rect width="640" height="320" rx="28" fill="#14141c"/>
<rect x="88" y="88" width="144" height="144" rx="24" fill="#f0c400"/>
<rect x="264" y="88" width="144" height="144" rx="72" fill="#2d3cff"/>
<rect x="440" y="88" width="112" height="144" rx="16" fill="#fffdf8"/>
</svg>`,
  },
  {
    key: 'mark-c',
    filename: 'partner-c.png',
    alt: 'A third partner',
    credit: 'Original placeholder mark. Not a real organisation.',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320" viewBox="0 0 640 320">
<rect width="640" height="320" rx="28" fill="#ebe6dc"/>
<path d="M120 240 L220 80 L320 240 Z" fill="#2d3cff"/>
<circle cx="440" cy="160" r="64" fill="#14141c"/>
<rect x="520" y="96" width="28" height="128" rx="14" fill="#f0c400"/>
</svg>`,
  },
]

function shot(key: string) {
  const picture = pictures.find((entry) => entry.key === key)
  if (!picture) throw new Error(`Missing Gather picture ${key}.`)
  return { media: `@${key}`, alt: picture.alt }
}

function quote(key: string, role: string) {
  return { quote: sampleQuote, name: 'Name Surname', role, photo: shot(key) }
}

const contact = {
  heading: 'The venue',
  address: 'Your address',
  phone: '01234 567890',
  email: 'hello@example.org',
  hours: [{ day: 'Saturday', hours: '10:00' }],
}

const indexingOff = { allowIndexing: false, robotsTxt: 'User-agent: *\nDisallow: /\n' }

export const gather = {
  key: 'gather',
  version: 1 as const,
  label: 'Gather',
  summary: 'A starter for a hall, a club or an event: what is on, one sample night, room hire and membership.',
  look: {
    brand: {
      tokens: {
        ink: '#14141c',
        paper: '#f6f3ec',
        muted: '#3f4454',
        accent: '#2d3cff',
        accentInk: '#fffdf8',
        line: '#e4ddd0',
        band: '#ebe6dc',
        urgent: '#9d1c3d',
        celebrate: '#0d7a52',
        highlight: '#f0c400',
      },
      fonts: {
        body: 'Manrope, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        heading: '"Space Grotesk", system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        hosted: ['space-grotesk', 'manrope'],
      },
      shape: {
        corners: 'round',
        controls: 'pill',
        shadow: 'lifted',
        density: 'regular',
        scale: 'bold',
        headings: 'caps',
        images: 'plain',
      },
      theme: 'default' as const,
      menuStyle: 'simple' as const,
      logo: '@logo',
    },
    header: {
      style: 'simple' as const,
      appearance: 'dark' as const,
      overHero: false,
      menuKey: 'main',
      cta: { label: 'Tickets', page: 'event' },
      utility: null,
    },
    footer: {
      paragraphs: ['A starter site for a hall, a club or an event. Replace this line.'],
      contact: { email: 'hello@example.org', phone: '01234 567890', address: 'Your address' },
      social: [],
      legalMenuKey: null,
      charityNumber: null,
      appearance: 'dark' as const,
      layout: 'columns' as const,
      tagline: { lead: 'Your venue', accent: '' },
      contactTitle: 'Visit',
      linksTitle: 'Pages',
      linksMenuKey: 'main',
      legalText: null,
    },
    defaults: {
      Hero: { layout: 'split', tone: 'accent' },
      Stats: { layout: 'band' },
      Gallery: { layout: 'mosaic' },
      Timeline: { layout: 'agenda' },
    },
  },
  content: {
    settings: { seo: indexingOff },
    embeds: [
      { key: 'enquiry', provider: 'tally', name: 'Enquiry form', config: { formId: SAMPLE_FORM_ID } },
      { key: 'map', provider: 'google_maps', name: 'Map', config: { url: SAMPLE_MAP_URL } },
    ],
    media: pictures,
    menus: {
      main: [
        { label: 'Home', page: 'home' },
        { label: "What's on", page: 'whats-on' },
        { label: 'Hire', page: 'hire' },
        { label: 'Join', page: 'join' },
      ],
    },
    pages: [
      {
        key: 'home',
        path: '/',
        title: 'Home',
        pageType: 'home',
        seo: { description: 'A starter site for a hall, a club or an event. Replace this with your own line.' },
        sections: [
          {
            type: 'Hero',
            props: {
              layout: 'split',
              tone: 'accent',
              heading: 'A night at your venue',
              subheading: 'A starter page for a hall, a club or an event. Replace this line.',
              image: shot('stage'),
              cta: { label: 'Tickets', href: '/events' },
            },
          },
          {
            type: 'CardGrid',
            props: {
              layout: 'cards',
              heading: "What's on",
              cards: [
                { title: 'Saturday night', label: 'Saturday, 10:00', text: 'A sample event. Replace the name and the time.', image: shot('stage'), link: { label: 'Tickets', href: '/events' } },
                { title: 'Sunday afternoon', label: 'Sunday, 14:00', text: 'Another sample slot. Replace it, or remove the card.', image: shot('field'), link: { label: "What's on", href: '/whats-on' } },
                { title: 'Hire the room', label: 'Any day', text: 'A sample room. Replace the rate on the hire page.', image: shot('lights'), link: { label: 'Hire', href: '/hire' } },
              ],
            },
          },
          {
            type: 'Stats',
            props: {
              layout: 'band',
              heading: 'Figures you will add',
              items: [
                { value: 'TBC', label: 'Nights listed' },
                { value: 'TBC', label: 'Rooms to hire' },
                { value: 'TBC', label: 'Members' },
              ],
            },
          },
          {
            type: 'Gallery',
            props: {
              layout: 'mosaic',
              background: 'dark',
              heading: 'On a night',
              images: [shot('stage'), shot('field'), shot('lights')],
            },
          },
          {
            type: 'Testimonials',
            props: {
              layout: 'cards',
              heading: 'In their words',
              items: [quote('person-1', 'A visitor'), quote('person-2', 'A member'), quote('person-3', 'A host')],
            },
          },
          {
            type: 'LogoCloud',
            props: {
              heading: 'Sponsors',
              logos: [{ logo: shot('mark-a') }, { logo: shot('mark-b') }, { logo: shot('mark-c') }],
            },
          },
          {
            type: 'CallToAction',
            props: {
              layout: 'band',
              tone: 'accent',
              heading: 'Get tickets',
              text: 'Replace this with how someone books.',
              button: { label: 'Tickets', href: '/events' },
            },
          },
        ],
      },
      {
        key: 'whats-on',
        path: '/whats-on',
        title: "What's on",
        pageType: 'standard',
        seo: { description: 'A sample list of what is on. Replace the times.' },
        sections: [
          {
            type: 'Hero',
            props: {
              layout: 'text',
              tone: 'neutral',
              size: 'short',
              heading: "What's on",
              subheading: 'A sample list. Replace the times.',
            },
          },
          {
            type: 'Timeline',
            props: {
              layout: 'agenda',
              heading: 'A sample day',
              items: [
                { when: '10:00', title: 'Doors', text: 'Replace this with what happens first.' },
                { when: '12:00', title: 'A sample slot', text: 'Replace this with the next part of the day.' },
                { when: '14:00', title: 'Another sample slot', text: 'Replace this, or remove the row.' },
              ],
            },
          },
          {
            type: 'CardGrid',
            props: {
              layout: 'rows',
              heading: 'Coming up',
              cards: [
                { title: 'Saturday night', label: 'Saturday, 10:00', text: 'The sample event. Replace the name and the time.', image: shot('stage'), link: { label: 'Tickets', href: '/events' } },
                { title: 'Sunday afternoon', label: 'Sunday, 14:00', text: 'Another sample slot. This one has no page of its own yet.', image: shot('field') },
              ],
            },
          },
        ],
      },
      {
        key: 'event',
        path: '/events',
        title: 'Saturday night',
        pageType: 'standard',
        seo: { description: 'A sample event. The time on this page is Saturday, 10:00.' },
        sections: [
          {
            type: 'Hero',
            props: {
              layout: 'cover',
              heading: 'Saturday night',
              subheading: 'A sample event. The time on this page is Saturday, 10:00.',
              image: shot('stage'),
            },
          },
          {
            type: 'RichText',
            props: {
              content: textDoc(['Replace this with what the night is. Keep it short.', 'The prices below are samples.']),
            },
          },
          {
            type: 'Timeline',
            props: {
              layout: 'agenda',
              heading: 'The night',
              items: [
                { when: '10:00', title: 'Doors', text: 'Replace this with what happens first.' },
                { when: '11:00', title: 'A sample slot', text: 'Replace this with the next part of the night.' },
                { when: '13:00', title: 'Close', text: 'Replace this with when the night ends.' },
              ],
            },
          },
          {
            type: 'Pricing',
            props: {
              layout: 'plans',
              heading: 'Tickets',
              intro: 'These prices are samples. Replace them.',
              items: [
                { name: 'Standing', price: 'Sample £10', period: 'a ticket' },
                { name: 'Seated', price: 'Sample £25', period: 'a ticket', highlight: true, tag: 'Sample' },
                { name: 'Member', price: 'Sample £5', period: 'a ticket' },
              ],
            },
          },
          {
            type: 'FAQ',
            props: {
              layout: 'accordion',
              heading: 'Questions',
              items: [
                { question: 'When does it start?', answer: textDoc(['The sample time is Saturday, 10:00. Replace it.']) },
                { question: 'What does a ticket cost?', answer: textDoc(['The prices on this page are samples. Replace them.']) },
              ],
            },
          },
          { type: 'ContactDetails', props: contact },
          { type: 'Embed', props: { embed: '@map', title: 'Map' } },
          {
            type: 'CallToAction',
            props: {
              layout: 'band',
              tone: 'accent',
              heading: 'Ask about this night',
              text: 'Replace this with how someone books.',
              button: { label: 'Hire the room', href: '/hire' },
            },
          },
        ],
      },
      {
        key: 'hire',
        path: '/hire',
        title: 'Hire the room',
        pageType: 'standard',
        seo: { description: 'Sample room rates. Replace the prices.' },
        sections: [
          {
            type: 'Hero',
            props: {
              layout: 'split',
              tone: 'accent',
              heading: 'Hire the room',
              subheading: 'A starter page for room rates. Replace the prices.',
              image: shot('lights'),
            },
          },
          {
            type: 'Pricing',
            props: {
              layout: 'list',
              heading: 'Room rates',
              intro: 'These rates are samples. Replace them.',
              items: [
                { name: 'Main room', price: 'Sample £80', period: 'an hour' },
                { name: 'Side room', price: 'Sample £40', period: 'an hour' },
                { name: 'Whole venue', price: 'Sample £200', period: 'an evening' },
              ],
            },
          },
          {
            type: 'Gallery',
            props: {
              layout: 'columns',
              heading: 'On a night',
              images: [shot('lights'), shot('stage'), shot('field')],
            },
          },
          {
            type: 'ContactDetails',
            props: { ...contact, heading: 'Ask about a date' },
          },
          { type: 'Embed', props: { embed: '@enquiry', title: 'Enquiry form' } },
        ],
      },
      {
        key: 'join',
        path: '/join',
        title: 'Join',
        pageType: 'standard',
        seo: { description: 'Sample membership prices. Replace them.' },
        sections: [
          {
            type: 'Hero',
            props: {
              layout: 'text',
              tone: 'neutral',
              size: 'short',
              heading: 'Membership',
              subheading: 'A starter page for membership. Replace the prices.',
            },
          },
          {
            type: 'Pricing',
            props: {
              layout: 'plans',
              heading: 'Membership',
              intro: 'These prices are samples. Replace them.',
              items: [
                { name: 'Guest', price: 'Sample £0', period: 'a visit' },
                { name: 'Member', price: 'Sample £15', period: 'a month', highlight: true, tag: 'Sample' },
                { name: 'Supporter', price: 'Sample £40', period: 'a month' },
              ],
            },
          },
          {
            type: 'Testimonials',
            props: {
              layout: 'strip',
              heading: 'In their words',
              items: [quote('person-2', 'A member'), quote('person-3', 'A host')],
            },
          },
          {
            type: 'FAQ',
            props: {
              layout: 'columns',
              heading: 'Questions',
              items: [
                { question: 'Who can join?', answer: textDoc(['Replace this with who membership is for.']) },
                { question: 'What does it cost?', answer: textDoc(['The prices above are samples. Replace them.']) },
              ],
            },
          },
          {
            type: 'CallToAction',
            props: {
              layout: 'band',
              tone: 'accent',
              heading: 'Join',
              text: 'Replace this with the next step.',
              button: { label: "See what's on", href: '/whats-on' },
            },
          },
        ],
      },
    ],
  },
}

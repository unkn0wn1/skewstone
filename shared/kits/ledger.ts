// Ledger: a starter for a local practice. The words are placeholders. The prices are examples, not fees.
import { SAMPLE_CALENDLY_URL, SAMPLE_MAP_URL } from '../embeds'
import { textDoc } from './text'

const unsplash = 'https://unsplash.com/license'
const sampleOffice = 'Sample photo for the Ledger starter, not a real practice.'
const samplePerson = 'Sample photo for the Ledger starter, not a member of staff.'

const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" rx="36" fill="#122033"/>
<path d="M132 112h64v224h184v64H132z" fill="#f4f7fb"/>
<rect x="396" y="112" width="48" height="48" fill="#0c5c66"/>
</svg>`

const markA = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160">
<rect width="320" height="160" fill="#f4f7fb"/>
<circle cx="72" cy="80" r="36" fill="none" stroke="#122033" stroke-width="8"/>
<rect x="128" y="64" width="148" height="12" fill="#0c5c66"/>
<rect x="128" y="88" width="96" height="8" fill="#122033"/>
</svg>`

const markB = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160">
<rect width="320" height="160" fill="#f4f7fb"/>
<rect x="36" y="36" width="88" height="88" fill="none" stroke="#122033" stroke-width="8"/>
<rect x="148" y="60" width="128" height="12" fill="#0c5c66"/>
<rect x="148" y="84" width="88" height="8" fill="#122033"/>
</svg>`

const pictures = [
  { key: 'office', file: 'scripts/demo-media/ledger/office.webp', filename: 'office-hallway.webp', alt: `An office hallway. ${sampleOffice}`, credit: `Nastuh Abootalebi, Unsplash (photo-1497366216548-37526070297c). ${unsplash}` },
  { key: 'meeting', file: 'scripts/demo-media/ledger/meeting.webp', filename: 'meeting-room.webp', alt: `A meeting room with a white table. ${sampleOffice}`, credit: `Craig Lovelidge, Unsplash (photo-1637665627832-dcd730049fbb). ${unsplash}` },
  { key: 'chairs', file: 'scripts/demo-media/ledger/chairs.webp', filename: 'office-chairs.webp', alt: `Chairs beside a table in an office. ${sampleOffice}`, credit: `Raj Rana, Unsplash (photo-1572521165329-b197f9ea3da6). ${unsplash}` },
  { key: 'desk', file: 'scripts/demo-media/ledger/desk.webp', filename: 'laptop-and-notebook.webp', alt: `A laptop beside an open notebook. ${sampleOffice}`, credit: `Nick Morrison, Unsplash (photo-1501504905252-473c47e087f8). ${unsplash}` },
  { key: 'lead', file: 'scripts/demo-media/person-alex.webp', filename: 'sample-portrait-1.webp', alt: samplePerson, credit: `Christina @ wocintechchat.com, Unsplash (photo-1573496359142-b8d87734a5a2). ${unsplash}` },
  { key: 'adviser', file: 'scripts/demo-media/person-jordan.webp', filename: 'sample-portrait-2.webp', alt: samplePerson, credit: `Albert Dera, Unsplash (photo-1500648767791-00dcc994a43e). ${unsplash}` },
  { key: 'assistant', file: 'scripts/demo-media/person-riley.webp', filename: 'sample-portrait-3.webp', alt: samplePerson, credit: `Christopher Campbell, Unsplash (photo-1544005313-94ddf0286df2). ${unsplash}` },
  { key: 'logo', filename: 'ledger-logo.png', alt: 'Your Organisation logo', credit: 'Original monogram for the Ledger starter. Not a real organisation.', svg: logoSvg },
  { key: 'mark-a', filename: 'sample-mark-a.png', alt: 'Sample accreditation mark', credit: 'Original sample mark for the Ledger starter. Not a real accreditation.', svg: markA },
  { key: 'mark-b', filename: 'sample-mark-b.png', alt: 'Sample accreditation mark', credit: 'Original sample mark for the Ledger starter. Not a real accreditation.', svg: markB },
]

function shot(key: string) {
  const picture = pictures.find((entry) => entry.key === key)
  if (!picture) throw new Error(`Missing Ledger picture ${key}.`)
  return { media: `@${key}`, alt: picture.alt }
}

function mark(key: string) {
  return { logo: shot(key) }
}

const examplePrice = 'Example price. Not a fee.'
const plans = [
  { name: 'A short piece of work', price: '£—', period: 'example', note: examplePrice, features: ['One conversation', 'A short note'] },
  { name: 'Ongoing help', price: '£—', period: 'example', note: examplePrice, tag: 'Example', highlight: true, features: ['A named contact', 'A written update'], cta: { label: 'Book a call', href: '/contact' } },
  { name: 'A larger piece of work', price: '£—', period: 'example', note: examplePrice, features: ['A longer brief', 'A written outcome'] },
]

export const ledger = {
  key: 'ledger',
  version: 1 as const,
  label: 'Ledger',
  summary: 'Calm and precise, for a local practice: an accountant, a solicitor, a clinic or a trade.',
  look: {
    brand: {
      tokens: {
        ink: '#122033',
        paper: '#f4f7fb',
        muted: '#3d5166',
        accent: '#0c5c66',
        accentInk: '#ffffff',
        line: '#d5dee8',
        band: '#e6eef4',
        urgent: '#8b1e1e',
        celebrate: '#1d6b4a',
        highlight: '#5aa8b0',
      },
      fonts: {
        body: 'Manrope, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        heading: 'Manrope, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        hosted: ['manrope'],
      },
      shape: {
        corners: 'subtle',
        controls: 'rounded',
        shadow: 'none',
        density: 'compact',
        scale: 'calm',
        headings: 'regular',
        images: 'plain',
      },
      theme: 'default' as const,
      menuStyle: 'simple' as const,
      logo: '@logo',
    },
    header: {
      style: 'simple' as const,
      appearance: 'light' as const,
      overHero: false,
      menuKey: 'main',
      cta: { label: 'Book a call', page: 'contact' },
      utility: { label: '01234 567890', page: 'contact' },
    },
    footer: {
      paragraphs: ['Your Organisation. Replace this with a sentence about the practice.'],
      contact: { email: 'hello@example.org', phone: '01234 567890', address: 'Your address' },
      social: [],
      legalMenuKey: null,
      charityNumber: null,
      appearance: 'light' as const,
      layout: 'columns' as const,
      tagline: { lead: 'Clear advice, in plain words', accent: '' },
      contactTitle: 'Contact',
      linksTitle: 'Pages',
      linksMenuKey: 'main',
      legalText: 'Sample starter for a local practice. Not a real organisation.',
    },
    defaults: {
      Hero: { layout: 'split' },
      CardGrid: { layout: 'plain', columns: '3' },
      CallToAction: { layout: 'split' },
      FAQ: { layout: 'columns' },
      Team: { layout: 'list' },
    },
  },
  content: {
    settings: { seo: { allowIndexing: false, robotsTxt: 'User-agent: *\nDisallow: /\n' } },
    embeds: [
      { key: 'map', provider: 'google_maps', name: 'Map (example)', config: { url: SAMPLE_MAP_URL } },
      { key: 'book', provider: 'calendly', name: 'Booking (example)', config: { url: SAMPLE_CALENDLY_URL } },
    ],
    media: pictures,
    menus: {
      main: [
        { label: 'Home', page: 'home' },
        { label: 'Services', page: 'services' },
        { label: 'Prices', page: 'prices' },
        { label: 'About', page: 'about' },
        { label: 'Contact', page: 'contact' },
      ],
    },
    pages: [
      {
        key: 'home',
        path: '/',
        title: 'Your Organisation',
        pageType: 'home',
        seo: { description: 'A sample site for a local practice. Replace this with what your organisation does.' },
        sections: [
          {
            type: 'Hero',
            props: {
              eyebrow: 'Your Organisation',
              heading: 'Clear advice, in plain words',
              subheading: 'A sample home page for a local practice. Replace it with what you do.',
              image: shot('office'),
              cta: { label: 'Book a call', href: '/contact' },
              secondary: { label: 'See prices', href: '/prices' },
              tone: 'primary',
              layout: 'split',
            },
          },
          { type: 'LogoCloud', props: { heading: 'Accreditations', logos: [mark('mark-a'), mark('mark-b')] } },
          {
            type: 'CardGrid',
            props: {
              heading: 'What we help with',
              layout: 'plain',
              columns: '3',
              cards: [
                { title: 'Advice', text: 'A sample service. Replace this with one thing you do.', link: { label: 'See this service', href: '/services/advice' } },
                { title: 'Papers', text: 'A sample service. Replace this with the documents you prepare.', link: { label: 'All services', href: '/services' } },
                { title: 'A visit', text: 'A sample service. Replace this with how a visit works.', link: { label: 'Book a call', href: '/contact' } },
              ],
            },
          },
          {
            type: 'Timeline',
            props: {
              heading: 'How it works',
              layout: 'steps',
              items: [
                { title: 'Tell us what you need', text: 'You say what the work is. This is sample text.' },
                { title: 'We agree the next step', text: 'You get a note of what happens next. This is sample text.' },
                { title: 'The work is done', text: 'Replace this with how a piece of work actually ends.' },
              ],
            },
          },
          {
            type: 'Testimonials',
            props: {
              heading: 'Sample quotes',
              layout: 'cards',
              items: [
                { quote: 'Sample quote', name: 'Name Surname', role: 'Sample role' },
                { quote: 'Sample quote', name: 'Name Surname', role: 'Sample role' },
                { quote: 'Sample quote', name: 'Name Surname', role: 'Sample role' },
              ],
            },
          },
          {
            type: 'Pricing',
            props: {
              heading: 'Example prices',
              intro: 'These prices are examples. Each £— stands in for a fee. Replace it with a price you were given.',
              layout: 'plans',
              items: plans,
            },
          },
          {
            type: 'FAQ',
            props: {
              heading: 'Questions',
              layout: 'columns',
              items: [
                { question: 'How do I start?', answer: textDoc(['Book a call. This answer is sample text.']) },
                { question: 'What do the prices mean?', answer: textDoc(['Each £— is an example. Replace it with your own fee.']) },
                { question: 'What should I bring?', answer: textDoc(['Replace this with what a new client should bring.']) },
              ],
            },
          },
          {
            type: 'CallToAction',
            props: {
              heading: 'Book a call',
              text: 'Tell us what you need. This is sample text.',
              button: { label: 'Book a call', href: '/contact' },
              layout: 'split',
              tone: 'accent',
            },
          },
        ],
      },
      {
        key: 'services',
        path: '/services',
        title: 'Services',
        pageType: 'standard',
        seo: { description: 'Sample services for a local practice. Replace them with the work you do.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'Services',
              subheading: 'Sample services for a local practice. Replace them with your own.',
              tone: 'primary',
              layout: 'text',
              size: 'short',
            },
          },
          {
            type: 'CardGrid',
            props: {
              heading: 'The work',
              layout: 'rows',
              cards: [
                { label: 'Advice', title: 'Advice', text: 'A sample service page follows. Replace the words with the real work.', image: shot('meeting'), link: { label: 'Read the example', href: '/services/advice' } },
                { label: 'Papers', title: 'Papers', text: 'A sample line. Replace it with the documents you prepare.', image: shot('desk'), link: { label: 'Book a call', href: '/contact' } },
                { label: 'A visit', title: 'A visit', text: 'A sample line. Replace it with how a visit works.', image: shot('chairs'), link: { label: 'Book a call', href: '/contact' } },
              ],
            },
          },
          {
            type: 'CallToAction',
            props: {
              heading: 'Not sure which one?',
              text: 'Book a call and say what you need. This is sample text.',
              button: { label: 'Book a call', href: '/contact' },
              layout: 'split',
              tone: 'accent',
            },
          },
        ],
      },
      {
        key: 'advice',
        path: '/services/advice',
        title: 'Advice',
        pageType: 'standard',
        parent: 'services',
        seo: { description: 'A sample service page. Replace it with one real service and your own fees.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'Advice',
              subheading: 'A sample service page. Replace it with one real service.',
              tone: 'primary',
              layout: 'text',
            },
          },
          {
            type: 'TextAndImage',
            props: {
              heading: 'What this covers',
              content: textDoc(['This is a sample service. Say what the work includes, and what it does not.', 'Replace both sentences before you publish.']),
              image: shot('desk'),
              layout: 'image-right',
            },
          },
          {
            type: 'Pricing',
            props: {
              heading: 'Example fees',
              intro: 'A sample price list. Each £— is an example, not a fee.',
              layout: 'list',
              items: [
                { name: 'A first conversation', price: '£—', note: examplePrice },
                { name: 'A written note', price: '£—', note: examplePrice },
                { name: 'A longer piece of work', price: '£—', note: examplePrice },
              ],
            },
          },
          {
            type: 'FAQ',
            props: {
              heading: 'Questions about this service',
              items: [
                { question: 'Who is this for?', answer: textDoc(['Replace this with who the service is for.']) },
                { question: 'How long does it take?', answer: textDoc(['Replace this with a time you can stand behind.']) },
              ],
            },
          },
          {
            type: 'CallToAction',
            props: {
              heading: 'Talk it through',
              text: 'Book a call about this sample service.',
              button: { label: 'Book a call', href: '/contact' },
              layout: 'split',
              tone: 'accent',
            },
          },
        ],
      },
      {
        key: 'prices',
        path: '/prices',
        title: 'Prices',
        pageType: 'standard',
        seo: { description: 'Example prices for a local practice. Each £— is a placeholder, not a fee.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'Prices',
              subheading: 'Example prices only. Each £— stands in for a fee you will replace.',
              tone: 'primary',
              layout: 'text',
            },
          },
          {
            type: 'Pricing',
            props: {
              heading: 'Example packages',
              intro: 'Three sample packages. Replace every £— with a price you were given.',
              layout: 'plans',
              items: plans,
            },
          },
          {
            type: 'Pricing',
            props: {
              heading: 'Extras (examples)',
              intro: 'A sample list of extras. Not a fee list.',
              layout: 'list',
              items: [
                { name: 'A letter', price: '£—', note: examplePrice },
                { name: 'A meeting', price: '£—', note: examplePrice },
                { name: 'A copy of a file', price: '£—', note: examplePrice },
              ],
            },
          },
          {
            type: 'FAQ',
            props: {
              heading: 'Questions about prices',
              layout: 'columns',
              items: [
                { question: 'Are these the real fees?', answer: textDoc(['No. Each £— is an example. Replace it before you publish.']) },
                { question: 'Do you add tax?', answer: textDoc(['Replace this with your own tax wording. Do not invent it.']) },
              ],
            },
          },
          {
            type: 'CallToAction',
            props: {
              heading: 'Ask about a fee',
              text: 'These figures are examples.',
              button: { label: 'Book a call', href: '/contact' },
              layout: 'panel',
              tone: 'accent',
            },
          },
        ],
      },
      {
        key: 'about',
        path: '/about',
        title: 'About',
        pageType: 'standard',
        seo: { description: 'A sample about page for a local practice. The names are placeholders.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'About',
              subheading: 'A sample page about a local practice.',
              tone: 'primary',
              layout: 'text',
            },
          },
          {
            type: 'RichText',
            props: {
              content: textDoc(['Your Organisation is a placeholder name. Replace this with who you are and who you help.', 'This starter does not name a real practice.']),
            },
          },
          {
            type: 'Team',
            props: {
              heading: 'People',
              intro: 'Sample names. Replace each one with a real person.',
              layout: 'list',
              people: [
                { name: 'Name Surname', role: 'Principal', bio: 'Replace this with a short note about this person.', photo: shot('lead') },
                { name: 'Name Surname', role: 'Adviser', bio: 'Replace this with a short note about this person.', photo: shot('adviser') },
                { name: 'Name Surname', role: 'Assistant', bio: 'Replace this with a short note about this person.', photo: shot('assistant') },
              ],
            },
          },
          {
            type: 'Stats',
            props: {
              heading: 'Figures',
              layout: 'plain',
              items: [
                { value: '—', label: 'Example figure' },
                { value: '—', label: 'Example figure' },
                { value: '—', label: 'Example figure' },
              ],
            },
          },
          {
            type: 'Timeline',
            props: {
              heading: 'A short history',
              layout: 'milestones',
              items: [
                { title: 'The practice starts', text: 'Replace this with what actually happened. No date is invented here.' },
                { title: 'Today', text: 'Replace this with where you are now.' },
              ],
            },
          },
        ],
      },
      {
        key: 'contact',
        path: '/contact',
        title: 'Contact',
        pageType: 'standard',
        seo: { description: 'A sample contact page. The phone number, email and address are placeholders.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'Contact',
              subheading: 'A sample contact page. The phone number and address are placeholders.',
              tone: 'primary',
              layout: 'text',
              size: 'short',
            },
          },
          {
            type: 'ContactDetails',
            props: {
              heading: 'How to reach you',
              address: 'Your address',
              phone: '01234 567890',
              email: 'hello@example.org',
              hours: [{ day: 'Weekdays', hours: 'Example hours' }],
            },
          },
          { type: 'Embed', props: { embed: '@map', title: 'Map (example)' } },
          { type: 'Embed', props: { embed: '@book', title: 'Book a call (example)' } },
        ],
      },
    ],
  },
}

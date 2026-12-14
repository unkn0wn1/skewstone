// Haven, a starter site for a local charity. Generic words and sample photos.
// Riverside's public demo uses this look and keeps its own pages.
import { SAMPLE_FORM_ID, SAMPLE_MAP_URL } from '../embeds'
import { textDoc } from './text'

const unsplash = 'https://unsplash.com/license'
const sampleAlt = 'Sample photo, not a member of this team.'

const pictures = [
  { key: 'hero', file: 'scripts/demo-media/haven/hero.webp', filename: 'haven-hero.webp', alt: 'Volunteers unloading donated fruit boxes from a van', credit: `Joel Muniz, Unsplash (photo-1593113598332-cd288d649433). ${unsplash}`, focal: { x: 800, y: 426 } },
  { key: 'produce', file: 'scripts/demo-media/haven/produce.webp', filename: 'haven-produce.webp', alt: 'Crates of fresh peppers, greens and citrus on a market shelf', credit: `Alison Marras, Unsplash (photo-1542838132-92c53300491e). ${unsplash}`, focal: { x: 480, y: 288 } },
  { key: 'greens', file: 'scripts/demo-media/haven/greens.webp', filename: 'haven-greens.webp', alt: 'Baskets of leafy greens on a shop counter', credit: `nrd, Unsplash (photo-1516594798947-e65505dbb29d). ${unsplash}`, focal: { x: 800, y: 587 } },
  { key: 'market', file: 'scripts/demo-media/haven/market.webp', filename: 'haven-market.webp', alt: 'A colourful stall of fresh fruit and vegetables', credit: `nrd, Unsplash (photo-1488459716781-31db52582fe9). ${unsplash}`, focal: { x: 500, y: 266 } },
  { key: 'hands', file: 'scripts/demo-media/haven/hands.webp', filename: 'haven-hands.webp', alt: 'Open hands holding coins and a note that says make a change', credit: `Katt Yukawa, Unsplash (photo-1532629345422-7515f3d16bb6). ${unsplash}` },
  { key: 'person-1', file: 'scripts/demo-media/haven/person-1.webp', filename: 'haven-person-1.webp', alt: sampleAlt, credit: `Christina @ wocintechchat.com, Unsplash (photo-1573496359142-b8d87734a5a2). ${unsplash}` },
  { key: 'person-2', file: 'scripts/demo-media/haven/person-2.webp', filename: 'haven-person-2.webp', alt: sampleAlt, credit: `Albert Dera, Unsplash (photo-1500648767791-00dcc994a43e). ${unsplash}` },
  { key: 'person-3', file: 'scripts/demo-media/haven/person-3.webp', filename: 'haven-person-3.webp', alt: sampleAlt, credit: `Christopher Campbell, Unsplash (photo-1544005313-94ddf0286df2). ${unsplash}` },
]

const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#8a3d18"/><path d="M96 292 256 132l160 160v176H320V320H192v148H96Z" fill="#fffaf5"/></svg>`
const funderCircle = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><circle cx="256" cy="256" r="150" fill="none" stroke="#8a3d18" stroke-width="36"/></svg>`
const funderDiamond = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><path d="M256 72 440 256 256 440 72 256Z" fill="none" stroke="#2a211c" stroke-width="36"/></svg>`
const trustMark = `<svg xmlns="http://www.w3.org/2000/svg" width="450" height="100" viewBox="0 0 450 100"><rect width="450" height="100" rx="16" fill="#8a3d18"/><path d="M36 74 80 30l44 44v24H100V62H60v36H36Z" fill="#fffaf5"/></svg>`
const markCredit = 'Original mark for the Haven starter kit. Not a real organisation.'

function shot(key: string) {
  const picture = pictures.find((entry) => entry.key === key)
  if (!picture) throw new Error(`Missing Haven picture ${key}.`)
  return { media: `@${key}`, alt: picture.alt }
}

const indexingOff = { allowIndexing: false, robotsTxt: 'User-agent: *\nDisallow: /\n' }
const sampleQuote = { quote: 'Sample quote', name: 'Name Surname', role: 'Role' }

export const haven = {
  key: 'haven',
  version: 1 as const,
  label: 'Haven',
  summary: 'Warm and editorial, for a local charity, food bank, rescue or hospice.',
  look: {
    brand: {
      tokens: {
        ink: '#2a211c',
        paper: '#fbf6ef',
        muted: '#5c5146',
        accent: '#8a3d18',
        accentInk: '#fffaf5',
        line: '#e7dccf',
        band: '#f3ebe1',
        urgent: '#8c1d1d',
        celebrate: '#2d6a45',
        highlight: '#c4a15a',
      },
      fonts: {
        body: '"Atkinson Hyperlegible", system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        heading: '"Source Serif 4", Georgia, "Times New Roman", serif',
        hosted: ['source-serif-4', 'atkinson-hyperlegible'],
      },
      shape: {
        corners: 'soft',
        controls: 'pill',
        shadow: 'soft',
        density: 'regular',
        scale: 'regular',
        headings: 'regular',
        images: 'framed',
      },
      theme: 'default' as const,
      menuStyle: 'centred' as const,
      logo: '@logo',
    },
    header: {
      style: 'centred' as const,
      appearance: 'light' as const,
      overHero: true,
      menuKey: 'main',
      cta: { label: 'Give', page: 'give', icon: 'heart' as const },
      utility: null,
    },
    footer: {
      paragraphs: ['Starter text for a local charity. Replace it with your organisation.'],
      contact: { email: 'hello@example.org', phone: '01234 567890', address: 'Your address' },
      social: [],
      legalMenuKey: null,
      charityNumber: null,
      appearance: 'dark' as const,
      layout: 'columns' as const,
      tagline: { lead: 'Help close to home', accent: '' },
      contactTitle: 'Contact',
      linksTitle: 'Pages',
      linksMenuKey: 'main',
      legalText: 'Starter text. Replace it with your organisation.',
    },
    defaults: {
      Stats: { layout: 'plain' },
      Testimonials: { layout: 'feature' },
      CallToAction: { tone: 'accent' },
    },
  },
  content: {
    settings: { seo: indexingOff },
    embeds: [
      { key: 'donate', provider: 'virtuous', name: 'Donation form', config: { formId: SAMPLE_FORM_ID } },
      { key: 'map', provider: 'google_maps', name: 'Map', config: { url: SAMPLE_MAP_URL } },
      { key: 'volunteer', provider: 'tally', name: 'Volunteer form', config: { formId: SAMPLE_FORM_ID } },
    ],
    media: [
      ...pictures,
      { key: 'logo', filename: 'haven-logo.png', alt: 'Haven', credit: markCredit, svg: logoSvg },
      { key: 'funder-a', filename: 'haven-funder-a.png', alt: 'Your Organisation', credit: markCredit, svg: funderCircle },
      { key: 'funder-b', filename: 'haven-funder-b.png', alt: 'A partner', credit: markCredit, svg: funderDiamond },
      { key: 'trust-mark', filename: 'haven-trust-mark.png', alt: 'Your Organisation', credit: markCredit, svg: trustMark },
    ],
    menus: {
      main: [
        { label: 'Home', page: 'home' },
        { label: 'About', page: 'about' },
        { label: 'Get help', page: 'get-help' },
        { label: 'Give', page: 'give' },
        { label: 'Volunteer', page: 'volunteer' },
        { label: 'Stories', page: 'stories' },
      ],
    },
    pages: [
      {
        key: 'home',
        path: '/',
        title: 'Help close to home',
        pageType: 'home',
        seo: { description: 'A starter site for a local charity. Replace the words, photos and contact details with your organisation.' },
        sections: [
          { type: 'Hero', props: { heading: 'Help close to home', subheading: 'A starter page for a local charity. Replace this line with what you do.', image: shot('hero'), cta: { label: 'Get help', href: '/get-help' }, tone: 'primary', layout: 'cover', mode: 'image', size: 'tall' } },
          { type: 'MatchBanner', props: { message: 'A seasonal note goes here. Replace this line, or remove the section.', tone: 'neutral', hideWhenPassed: true, cta: { label: 'Give', href: '/give' } } },
          {
            type: 'Stats',
            props: {
              heading: 'Figures you will add',
              layout: 'plain',
              items: [
                { value: 'TBC', label: 'People helped' },
                { value: 'TBC', label: 'Volunteers' },
                { value: 'TBC', label: 'Days open' },
              ],
            },
          },
          {
            type: 'TextAndImage',
            props: {
              heading: 'What this place is for',
              content: textDoc(['Replace this with a short account of the charity, in plain words.', 'Say who you help, and how a neighbour can take part.']),
              image: shot('produce'),
              layout: 'image-right',
            },
          },
          {
            type: 'CardGrid',
            props: {
              heading: 'Three ways to take part',
              layout: 'cards',
              cards: [
                { title: 'Get help', text: 'Replace this with how someone asks for support.', image: shot('greens'), link: { label: 'Get help', href: '/get-help' } },
                { title: 'Give', text: 'Replace this with how a gift is used.', image: shot('hands'), link: { label: 'Give', href: '/give' } },
                { title: 'Volunteer', text: 'Replace this with what a volunteer actually does.', image: shot('market'), link: { label: 'Volunteer', href: '/volunteer' } },
              ],
            },
          },
          { type: 'Testimonials', props: { heading: 'In their words', layout: 'feature', items: [{ ...sampleQuote, photo: shot('person-3') }] } },
          {
            type: 'DonationProgress',
            props: {
              heading: 'Appeal progress',
              raised: 'TBC',
              goal: 'TBC',
              label: 'raised so far',
              matchLine: 'Replace these figures before publishing.',
              cta: { label: 'Give', href: '/give' },
            },
          },
          { type: 'CallToAction', props: { tone: 'accent', heading: 'Give, or ask for help', text: 'Replace this with the next step you want a visitor to take.', button: { label: 'Give', href: '/give' } } },
        ],
      },
      {
        key: 'about',
        path: '/about',
        title: 'About',
        pageType: 'standard',
        seo: { description: 'Who runs this charity, in starter text. Replace it with your own account, people and partners.' },
        sections: [
          { type: 'Hero', props: { heading: 'About this charity', subheading: 'Replace this with who you are, in a sentence.', image: shot('greens'), layout: 'split', tone: 'primary' } },
          { type: 'RichText', props: { content: textDoc(['Replace this with the story of the organisation. Keep it short.', 'Do not leave this starter text on a published site.']) } },
          {
            type: 'Timeline',
            props: {
              heading: 'How you got here',
              layout: 'milestones',
              items: [
                { title: 'How it began', text: 'Replace this with what actually happened. Leave the date out until you have one.' },
                { title: 'What happens now', text: 'Replace this with the work you do today.' },
              ],
            },
          },
          {
            type: 'Team',
            props: {
              heading: 'Staff',
              intro: 'Replace these names with real people.',
              layout: 'grid',
              people: [
                { name: 'Name Surname', role: 'Coordinator', bio: 'Replace this with a short note about the person.', photo: shot('person-1') },
                { name: 'Name Surname', role: 'Volunteer', bio: 'Replace this with a short note about the person.', photo: shot('person-2') },
              ],
            },
          },
          {
            type: 'Team',
            props: {
              heading: 'Trustees',
              intro: 'Names and roles only. Replace them with the real board.',
              layout: 'names',
              people: [
                { name: 'Name Surname', role: 'Trustee' },
                { name: 'Name Surname', role: 'Trustee' },
              ],
            },
          },
          {
            type: 'LogoCloud',
            props: {
              heading: 'Partners',
              logos: [
                { logo: { media: '@funder-a', alt: 'Your Organisation' } },
                { logo: { media: '@funder-b', alt: 'A partner' } },
              ],
            },
          },
          { type: 'CallToAction', props: { layout: 'split', tone: 'accent', heading: 'Want to help?', text: 'Give, or offer your time.', button: { label: 'Give', href: '/give' } } },
        ],
      },
      {
        key: 'get-help',
        path: '/get-help',
        title: 'Get help',
        pageType: 'standard',
        seo: { description: 'How to ask this charity for help. Starter text: replace the services, hours and map.' },
        sections: [
          { type: 'Hero', props: { heading: 'Get help', subheading: 'Replace this with how someone reaches you.', layout: 'text', tone: 'neutral', size: 'short' } },
          {
            type: 'CardGrid',
            props: {
              heading: 'What you can ask for',
              layout: 'plain',
              cards: [
                { title: 'Practical help', text: 'Replace this with one kind of support you offer.' },
                { title: 'A conversation', text: 'Replace this with how someone gets in touch.' },
                { title: 'What to bring', text: 'Replace this with anything a visitor should have with them.' },
              ],
            },
          },
          {
            type: 'ContactDetails',
            props: {
              heading: 'Your opening hours',
              address: 'Your address',
              phone: '01234 567890',
              email: 'hello@example.org',
              hours: [
                { day: 'Monday to Friday', hours: '9am to 5pm' },
                { day: 'Saturday', hours: '10am to 2pm' },
                { day: 'Sunday', hours: 'Closed' },
              ],
            },
          },
          { type: 'Embed', props: { embed: '@map', title: 'Map' } },
          {
            type: 'FAQ',
            props: {
              heading: 'Questions people ask',
              items: [
                { question: 'Who can ask for help?', answer: textDoc(['Replace this answer with who you can support.']) },
                { question: 'How soon will someone reply?', answer: textDoc(['Replace this answer with your real response time.']) },
              ],
            },
          },
        ],
      },
      {
        key: 'give',
        path: '/give',
        title: 'Give',
        pageType: 'campaign',
        seo: { description: 'A starter appeal. Replace the amounts, the form and the figures before you publish.' },
        sections: [
          { type: 'Hero', props: { heading: 'Give', subheading: 'Replace this with what a gift pays for.', image: shot('hands'), layout: 'cover', tone: 'primary' } },
          {
            type: 'ImpactTiers',
            props: {
              heading: 'Example amounts',
              intro: 'Example amounts. Replace them with what a gift pays for.',
              layout: 'picker',
              items: [
                { amount: '£10', title: 'A small gift', explanation: 'Replace this with a real outcome.', image: shot('produce') },
                { amount: '£25', title: 'A larger gift', explanation: 'Replace this with a real outcome.', image: shot('greens') },
                { amount: '£50', title: 'A gift that goes further', explanation: 'Replace this with a real outcome.', image: shot('market') },
              ],
              otherAmount: 'Or give a different amount',
              cta: { label: 'Give', href: '#donate' },
            },
          },
          { type: 'DonationEmbed', props: { heading: 'Give', embed: '@donate', anchor: 'donate', currency: '£' } },
          {
            type: 'TrustStrip',
            props: {
              heading: 'Marks you will add',
              intro: 'Replace this with a real registration or partner mark.',
              items: [{ name: 'Your Organisation', logo: { media: '@trust-mark', alt: 'Your Organisation' }, note: 'Replace with a real mark' }],
            },
          },
          {
            type: 'Testimonials',
            props: {
              heading: 'In their words',
              layout: 'strip',
              items: [sampleQuote, { quote: 'Sample quote', name: 'Name Surname', role: 'Role' }],
            },
          },
          {
            type: 'FAQ',
            props: {
              heading: 'Questions about giving',
              layout: 'columns',
              items: [
                { question: 'Where does a gift go?', answer: textDoc(['Replace this with a plain account of how money is spent.']) },
                { question: 'Can I give another way?', answer: textDoc(['Replace this with the other ways someone can give.']) },
              ],
            },
          },
        ],
      },
      {
        key: 'volunteer',
        path: '/volunteer',
        title: 'Volunteer',
        pageType: 'standard',
        seo: { description: 'How to volunteer, in starter text. Replace the steps, photos and form with your own.' },
        sections: [
          { type: 'Hero', props: { heading: 'Volunteer', subheading: 'Replace this with what you need help with.', image: shot('market'), layout: 'split', tone: 'primary' } },
          {
            type: 'Timeline',
            props: {
              heading: 'How it works',
              layout: 'steps',
              items: [
                { title: 'Get in touch', text: 'Tell the organisation you want to help.' },
                { title: 'Hear back', text: 'Someone replies with the next step.' },
                { title: 'Start', text: 'You join a session that already exists.' },
              ],
            },
          },
          { type: 'Gallery', props: { heading: 'The work', layout: 'mosaic', images: [shot('hero'), shot('produce'), shot('greens'), shot('market')] } },
          { type: 'Embed', props: { embed: '@volunteer', title: 'Volunteer form' } },
          {
            type: 'FAQ',
            props: {
              heading: 'Questions about volunteering',
              items: [
                { question: 'Do I need experience?', answer: textDoc(['Replace this with what you expect from a new volunteer.']) },
                { question: 'How much time does it take?', answer: textDoc(['Replace this with the real time you ask for.']) },
              ],
            },
          },
        ],
      },
      {
        key: 'stories',
        path: '/stories',
        title: 'Stories',
        pageType: 'standard',
        seo: { description: 'A starter list of stories. Replace the sample with something that happened.' },
        sections: [
          { type: 'Hero', props: { heading: 'Stories', subheading: 'Replace this with why you tell them.', layout: 'text', tone: 'primary' } },
          {
            type: 'CardGrid',
            props: {
              heading: 'One sample story',
              layout: 'rows',
              cards: [{ label: 'Sample', title: 'A sample story', text: 'Replace this with a real story.', image: shot('produce'), link: { label: 'Read', href: '/stories/sample' } }],
            },
          },
        ],
      },
      {
        key: 'sample',
        path: '/stories/sample',
        title: 'A sample story',
        pageType: 'story',
        parent: 'stories',
        seo: { description: 'A sample story for this starter site. Replace it with something that happened.' },
        sections: [
          { type: 'RichText', props: { content: textDoc(['Replace this with a real story. Do not publish this starter text as fact.']) } },
          {
            type: 'StoryBeforeAfter',
            props: {
              heading: 'Before and after',
              content: textDoc(['Replace this with what changed, and use real photos.']),
              before: shot('produce'),
              beforeCaption: 'Before. Replace this photo.',
              after: shot('greens'),
              afterCaption: 'After. Replace this photo.',
            },
          },
          { type: 'Quote', props: { text: 'Sample quote', attribution: 'Name Surname' } },
          { type: 'CallToAction', props: { layout: 'panel', tone: 'accent', heading: 'Help the next person', text: 'Replace this with a real ask.', button: { label: 'Give', href: '/give' } } },
        ],
      },
    ],
  },
}

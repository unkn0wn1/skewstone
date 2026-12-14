// Atelier: a quiet, image-first starter for a studio or a portfolio.
import { textDoc } from './text'

const samplePerson = 'Sample photo, not a member of this studio.'
const sampleWork = 'Sample photo, not a project of this studio.'
const unsplash = 'https://unsplash.com/license'
const markCredit = 'Original placeholder mark. Not a real client.'

const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#f6f4f1"/>
<rect x="72" y="72" width="368" height="368" fill="#c4361a"/>
<rect x="72" y="328" width="368" height="112" fill="#141414"/>
</svg>`

function mark(body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160" fill="none">${body}</svg>`
}

const pictures = [
  { key: 'house', file: 'scripts/demo-media/atelier/house.webp', filename: 'atelier-house.webp', alt: `A white house with a flat roof, a lawn and a pine tree. ${sampleWork}`, credit: `Pixasquare, Unsplash (photo-1523217582562-09d0def993a6). ${unsplash}` },
  { key: 'facade', file: 'scripts/demo-media/atelier/facade.webp', filename: 'atelier-facade.webp', alt: `A white angular building with a glass front under a pale sky. ${sampleWork}`, credit: `Lance Anderson, Unsplash (photo-1487958449943-2429e8be8625). ${unsplash}` },
  { key: 'room', file: 'scripts/demo-media/atelier/room.webp', filename: 'atelier-room.webp', alt: `A living room with a blue sofa, plants and a wooden floor. ${sampleWork}`, credit: `Jarek Ceborski, Unsplash (photo-1493809842364-78817add7ffb). ${unsplash}` },
  { key: 'brick', file: 'scripts/demo-media/atelier/brick.webp', filename: 'atelier-brick.webp', alt: `The corner of a dark brick building against a blue sky. ${sampleWork}`, credit: `Étienne Beauregard-Riverin, Unsplash (photo-1448630360428-65456885c650). ${unsplash}` },
  { key: 'kitchen', file: 'scripts/demo-media/atelier/kitchen.webp', filename: 'atelier-kitchen.webp', alt: `A long kitchen with wood cabinets and glass doors to a garden. ${sampleWork}`, credit: `Jason Briscoe, Unsplash (photo-1502005097973-6a7082348e28). ${unsplash}` },
  { key: 'principal', file: 'scripts/demo-media/atelier/person-1.webp', filename: 'atelier-person-1.webp', alt: samplePerson, credit: `Christina @ wocintechchat.com, Unsplash (photo-1573496359142-b8d87734a5a2). ${unsplash}` },
  { key: 'designer', file: 'scripts/demo-media/atelier/person-2.webp', filename: 'atelier-person-2.webp', alt: samplePerson, credit: `Albert Dera, Unsplash (photo-1500648767791-00dcc994a43e). ${unsplash}` },
  { key: 'maker', file: 'scripts/demo-media/atelier/person-3.webp', filename: 'atelier-person-3.webp', alt: samplePerson, credit: `Christopher Campbell, Unsplash (photo-1544005313-94ddf0286df2). ${unsplash}` },
  { key: 'logo', filename: 'atelier-logo.png', alt: 'Atelier', credit: 'Original mark for the Atelier starter.', svg: logoSvg },
  { key: 'client-one', filename: 'client-mark-one.png', alt: 'A client', credit: markCredit, svg: mark('<rect width="320" height="160" fill="#f6f4f1"/><rect x="24" y="40" width="80" height="80" fill="#c4361a"/><rect x="120" y="68" width="176" height="24" fill="#141414"/>') },
  { key: 'client-two', filename: 'client-mark-two.png', alt: 'A client', credit: markCredit, svg: mark('<rect width="320" height="160" fill="#f6f4f1"/><circle cx="72" cy="80" r="40" fill="#141414"/><rect x="132" y="72" width="164" height="16" fill="#c4361a"/>') },
  { key: 'client-three', filename: 'client-mark-three.png', alt: 'A client', credit: markCredit, svg: mark('<rect width="320" height="160" fill="#f6f4f1"/><rect x="28" y="36" width="120" height="88" fill="#141414"/><rect x="168" y="56" width="124" height="48" fill="#c4361a"/>') },
  { key: 'client-four', filename: 'client-mark-four.png', alt: 'A client', credit: markCredit, svg: mark('<rect width="320" height="160" fill="#f6f4f1"/><path d="M48 120 L112 32 L176 120 Z" fill="#c4361a"/><rect x="200" y="72" width="96" height="16" fill="#141414"/>') },
]

function shot(key: string) {
  const picture = pictures.find((entry) => entry.key === key)
  if (!picture) throw new Error(`Missing Atelier picture ${key}.`)
  return { media: `@${key}`, alt: picture.alt }
}

function logo(key: string) {
  return { logo: shot(key) }
}

const indexingOff = { allowIndexing: false, robotsTxt: 'User-agent: *\nDisallow: /\n' }
const quote = { quote: 'Sample quote', name: 'Name Surname', role: 'Client' }
const person = (role: string, photo: string) => ({
  name: 'Name Surname',
  role,
  bio: 'Replace this with a short bio.',
  photo: shot(photo),
})

export const atelier = {
  key: 'atelier',
  version: 1 as const,
  label: 'Atelier',
  summary: 'Quiet and image-first, for an architect, photographer, design studio or maker.',
  look: {
    brand: {
      tokens: {
        ink: '#141414',
        paper: '#f6f4f1',
        muted: '#5c574f',
        accent: '#c4361a',
        accentInk: '#fff8f5',
        line: '#e4dfd8',
        band: '#ece8e2',
        urgent: '#8e1e1e',
        celebrate: '#6b3a32',
        highlight: '#d24a2e',
      },
      fonts: {
        body: 'Inter, system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        heading: '"Fraunces", Georgia, "Times New Roman", serif',
        hosted: ['fraunces', 'inter'],
      },
      shape: {
        corners: 'none',
        controls: 'square',
        shadow: 'none',
        density: 'airy',
        scale: 'display',
        headings: 'light',
        images: 'plain',
      },
      theme: 'default' as const,
      menuStyle: 'hamburger' as const,
      logo: '@logo',
    },
    header: {
      style: 'hamburger' as const,
      appearance: 'light' as const,
      overHero: false,
      menuKey: 'main',
      cta: null,
      utility: null,
    },
    footer: {
      paragraphs: ['Starter text for a studio or a portfolio. Replace it.'],
      contact: { email: 'hello@example.org', phone: '01234 567890', address: 'Your address' },
      social: [],
      legalMenuKey: null,
      charityNumber: null,
      appearance: 'light' as const,
      layout: 'simple' as const,
      tagline: null,
      contactTitle: null,
      linksTitle: null,
      linksMenuKey: null,
      legalText: 'Starter text. Replace it with your organisation.',
    },
    defaults: {
      Hero: { layout: 'text' },
      CardGrid: { layout: 'overlay', columns: '2' },
      Gallery: { layout: 'columns' },
      CallToAction: { layout: 'split' },
      Testimonials: { layout: 'strip' },
    },
  },
  content: {
    settings: { seo: indexingOff },
    media: pictures,
    menus: {
      main: [
        { label: 'Home', page: 'home' },
        { label: 'Work', page: 'work' },
        { label: 'Studio', page: 'studio' },
        { label: 'Contact', page: 'contact' },
      ],
    },
    pages: [
      {
        key: 'home',
        path: '/',
        title: 'Work, shown plainly',
        pageType: 'home',
        seo: { description: 'A starter site for a studio or a portfolio. Replace this description.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'Work, shown plainly.',
              subheading: 'A starter for a studio or a portfolio. Replace this with your own line.',
              cta: { label: 'See the work', href: '/work' },
              layout: 'text',
            },
          },
          {
            type: 'Gallery',
            props: {
              heading: 'Selected work',
              layout: 'mosaic',
              images: [shot('house'), shot('facade'), shot('room'), shot('brick')],
            },
          },
          {
            type: 'CardGrid',
            props: {
              heading: 'Projects',
              layout: 'overlay',
              columns: '2',
              cards: [
                { title: 'Sample project', text: 'Replace this with a project.', image: shot('house'), link: { label: 'Sample project', href: '/work/sample' } },
                { title: 'Add a project', text: 'Add another project here.', image: shot('facade'), link: { label: 'Add a project', href: '/contact' } },
              ],
            },
          },
          {
            type: 'TextAndImage',
            props: {
              heading: 'The studio',
              content: textDoc(['Replace this with who you are and the kind of work you take on.']),
              image: shot('room'),
              layout: 'image-right',
              style: 'bleed',
            },
          },
          {
            type: 'Testimonials',
            props: {
              heading: 'In their words',
              layout: 'strip',
              items: [quote, quote, quote],
            },
          },
          {
            type: 'CallToAction',
            props: {
              heading: 'Start a project',
              text: 'Tell us what you want to make. Replace this line.',
              layout: 'split',
              button: { label: 'Start a project', href: '/contact' },
              tone: 'primary',
            },
          },
        ],
      },
      {
        key: 'work',
        path: '/work',
        title: 'Work',
        pageType: 'standard',
        seo: { description: 'Projects for this studio. Replace this description.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'Work',
              subheading: 'A short list of projects. Replace these cards.',
              layout: 'text',
              size: 'short',
            },
          },
          {
            type: 'CardGrid',
            props: {
              heading: 'Projects',
              layout: 'overlay',
              columns: '2',
              cards: [
                { title: 'Sample project', text: 'Replace this with a project.', image: shot('house'), link: { label: 'Sample project', href: '/work/sample' } },
                { title: 'Add a project', text: 'Add another project here.', image: shot('kitchen'), link: { label: 'Add a project', href: '/contact' } },
                { title: 'Add another project', text: 'Add another project here.', image: shot('room'), link: { label: 'Add a project', href: '/contact' } },
                { title: 'Add a third project', text: 'Add another project here.', image: shot('brick'), link: { label: 'Add a project', href: '/contact' } },
              ],
            },
          },
        ],
      },
      {
        key: 'sample',
        path: '/work/sample',
        title: 'Sample project',
        pageType: 'standard',
        parent: 'work',
        seo: { description: 'A sample project. Replace this description.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'Sample project',
              subheading: 'Replace this with the project name.',
              image: shot('house'),
              layout: 'cover',
              size: 'full',
            },
          },
          {
            type: 'RichText',
            props: {
              content: textDoc([
                'Replace this with the brief: what the work was, and what changed.',
                'Keep it short. Do not add figures you cannot stand behind.',
              ]),
            },
          },
          {
            type: 'Gallery',
            props: {
              heading: 'The work',
              layout: 'columns',
              images: [shot('kitchen'), shot('brick'), shot('facade')],
            },
          },
          {
            type: 'Stats',
            props: {
              heading: 'Figures',
              layout: 'plain',
              background: 'dark',
              items: [
                { value: 'TBC', label: 'Add a figure' },
                { value: 'TBC', label: 'Add another' },
                { value: 'TBC', label: 'Add a third' },
              ],
            },
          },
          {
            type: 'Quote',
            props: { text: 'Sample quote', attribution: 'Name Surname' },
          },
          {
            type: 'CallToAction',
            props: {
              heading: 'Next project',
              text: 'Replace this with the next piece of work.',
              layout: 'panel',
              button: { label: 'See the work', href: '/work' },
              tone: 'primary',
            },
          },
        ],
      },
      {
        key: 'studio',
        path: '/studio',
        title: 'The studio',
        pageType: 'standard',
        seo: { description: 'The studio. Replace this description.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'The studio',
              subheading: 'Replace this with the practice.',
              image: shot('room'),
              layout: 'split',
            },
          },
          {
            type: 'RichText',
            props: { content: textDoc(['Replace this with how the studio works.']) },
          },
          {
            type: 'Team',
            props: {
              heading: 'People',
              intro: 'Replace these names with the real people.',
              layout: 'grid',
              people: [person('Principal', 'principal'), person('Designer', 'designer'), person('Maker', 'maker')],
            },
          },
          {
            type: 'LogoCloud',
            props: {
              heading: 'Clients',
              logos: [logo('client-one'), logo('client-two'), logo('client-three'), logo('client-four')],
            },
          },
          {
            type: 'Timeline',
            props: {
              heading: 'Awards',
              layout: 'milestones',
              items: [
                { title: 'Add an award', text: 'Replace this with an award, or remove the section.' },
                { title: 'Add another', text: 'Leave the date out until you have one.' },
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
        seo: { description: 'How to reach this studio. Replace this description.' },
        sections: [
          {
            type: 'Hero',
            props: {
              heading: 'Contact',
              subheading: 'Replace this with how to reach you.',
              layout: 'text',
            },
          },
          {
            type: 'ContactDetails',
            props: {
              heading: 'Your Organisation',
              address: 'Your address',
              phone: '01234 567890',
              email: 'hello@example.org',
              hours: [{ day: 'Weekdays', hours: 'Add your hours' }],
            },
          },
          {
            type: 'CallToAction',
            props: {
              heading: 'Start a project',
              text: 'Tell us what you want to make. Replace this line.',
              layout: 'split',
              button: { label: 'Start a project', href: '/contact' },
              tone: 'primary',
            },
          },
        ],
      },
    ],
  },
}

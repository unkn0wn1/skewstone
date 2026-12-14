// Lumenvale Group, the public demo's corporate site. Dates on the news are filled in when a site is created.
import { textDoc } from './text'

const generated = 'Generated for the Skewstone demo. No third-party photograph.'
const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" rx="96" fill="#0b5d73"/>
<path d="M136 120h56v216h184v56H136z" fill="#ffffff"/>
<path d="M248 120h128v56H248z" fill="#e0a526"/></svg>`

const pictures = [
  { key: 'hero', filename: 'lumenvale-city.webp', alt: 'Abstract artwork of city lights at dusk in deep blue and gold', credit: generated, artwork: { palette: ['#0d1b2a', '#0b5d73', '#e0a526'] as [string, string, string], seed: 7 } },
  { key: 'energy', filename: 'lumenvale-energy.webp', alt: 'Abstract artwork in green and lime suggesting clean energy', credit: generated, artwork: { palette: ['#1b2a1f', '#2f7d4f', '#d8e86b'] as [string, string, string], seed: 11 } },
  { key: 'logistics', filename: 'lumenvale-logistics.webp', alt: 'Abstract artwork in indigo and sky blue suggesting moving freight', credit: generated, artwork: { palette: ['#1c1f33', '#3b4a9c', '#7fc8f8'] as [string, string, string], seed: 23 } },
  { key: 'water', filename: 'lumenvale-water.webp', alt: 'Abstract artwork in teal and aqua suggesting water', credit: generated, artwork: { palette: ['#062a36', '#0e7c86', '#9be3de'] as [string, string, string], seed: 31 } },
  { key: 'digital', filename: 'lumenvale-digital.webp', alt: 'Abstract artwork in violet and pink suggesting data networks', credit: generated, artwork: { palette: ['#1a1023', '#5b2a86', '#f08bd2'] as [string, string, string], seed: 43 } },
  { key: 'people', filename: 'lumenvale-people.webp', alt: 'Abstract artwork in warm copper tones', credit: generated, artwork: { palette: ['#2a1a12', '#a3542a', '#f3c98b'] as [string, string, string], seed: 59 } },
  { key: 'logo', filename: 'lumenvale-logo.png', alt: 'Lumenvale Group logo', credit: 'Original monogram for the fictional Lumenvale Group.', svg: logoSvg },
]

function shot(key: string) {
  const picture = pictures.find((entry) => entry.key === key)
  if (!picture) throw new Error(`Missing Lumenvale picture ${key}.`)
  return { media: `@${key}`, alt: picture.alt }
}

const newsCards = (limit?: number) => ({ source: 'news' as const, ...(limit === undefined ? {} : { limit }) })

export const lumenvale = {
  key: 'lumenvale',
  version: 1 as const,
  label: 'Lumenvale Group',
  summary: 'Lumenvale Group, a fictional infrastructure company: home, about, services, a dated news section and contact.',
  look: {
    brand: {
      tokens: {
        ink: '#13202f',
        paper: '#ffffff',
        muted: '#4a5868',
        accent: '#0b5d73',
        accentInk: '#ffffff',
        line: '#dde3ea',
        band: '#eef3f7',
        urgent: '#9b1c1c',
        celebrate: '#0b5d73',
        highlight: '#e0a526',
      },
      theme: 'default' as const,
      menuStyle: 'simple' as const,
      logo: '@logo',
    },
    header: {
      style: 'simple' as const,
      appearance: 'light' as const,
      overHero: true,
      menuKey: 'main',
      cta: { label: 'Contact us', page: 'contact' },
      utility: null,
    },
    footer: {
      paragraphs: ['Lumenvale Group designs, builds and runs energy, logistics, water and digital infrastructure.'],
      contact: { email: 'hello@lumenvale.example', phone: '01632 960 400', address: '1 Meridian Quay, Lumenvale' },
      social: [],
      legalMenuKey: null,
      charityNumber: null,
      appearance: 'dark' as const,
      layout: 'columns' as const,
      tagline: { lead: 'Infrastructure that keeps cities moving', accent: '' },
      contactTitle: 'Head office',
      linksTitle: 'Pages',
      linksMenuKey: 'main',
      legalText: 'A fictional company for the Skewstone public demo. Not a real organisation.',
    },
    defaults: {},
  },
  content: {
    settings: { seo: { allowIndexing: false, robotsTxt: 'User-agent: *\nDisallow: /\n' } },
    media: pictures,
    menus: {
      main: [
        { label: 'Home', page: 'home' },
        { label: 'About', page: 'about' },
        { label: 'What we do', page: 'services' },
        { label: 'News', page: 'news' },
        { label: 'Contact', page: 'contact' },
      ],
    },
    banner: {
      enabled: true,
      message: 'This is a public Skewstone demo. Lumenvale is fictional.',
      link: { label: 'Edit this site', url: '@adminUrl' },
      tone: 'info' as const,
    },
    news: {
      cardLinkLabel: 'Read the story',
      article: {
        pageType: 'standard',
        parent: 'news',
        closing: { heading: 'More from Lumenvale', label: 'All news', href: '/news', tone: 'accent' as const },
      },
      posts: [
        {
          key: 'harbour-district-heat-network',
          title: 'Harbour District heat network goes live',
          daysAgo: 3,
          summary: 'Twelve kilometres of new pipework now carry recovered heat to 4,800 homes and two hospitals.',
          image: '@energy',
          body: [
            'The Harbour District heat network, designed and built by Lumenvale Energy Systems, began supplying homes this week after a two-year programme.',
            'Waste heat from the district’s data centres and the wastewater plant is captured, raised to the right temperature and sent through twelve kilometres of insulated pipe.',
            '“The best energy is the energy a city already makes,” said programme director Ines Okafor. “This network turns it into warm homes.”',
          ],
        },
        {
          key: 'northgate-logistics-hub-opens',
          title: 'Northgate logistics hub opens to its first tenants',
          daysAgo: 10,
          summary: 'A rail-connected hub that moves freight off the motorway and onto electric last-mile fleets.',
          image: '@logistics',
          body: [
            'Northgate, our largest logistics hub to date, welcomed its first tenants on schedule.',
            'Every bay is rail-connected, and charging for 300 electric vans is built in from day one, so freight arrives by train and leaves without diesel.',
            'The site’s operating system, built by Lumenvale Digital, books slots for trains, trucks and vans in one plan.',
          ],
        },
        {
          key: 'annual-sustainability-report-2026',
          title: 'Our 2026 sustainability report',
          daysAgo: 18,
          summary: 'Scope 1 and 2 emissions down 31% since 2022, and every new project now carries a whole-life carbon budget.',
          image: '@people',
          body: [
            'Today we published our 2026 sustainability report.',
            'Operational emissions are down 31% since our 2022 baseline. Every new project now starts with a whole-life carbon budget that the client signs off alongside cost and programme.',
            'The full report, with our methods and the figures behind them, is available from our investor relations team.',
          ],
        },
        {
          key: 'river-valley-water-contract',
          title: 'Lumenvale selected for River Valley water upgrade',
          daysAgo: 27,
          summary: 'A ten-year partnership to renew treatment works and cut leakage across the valley.',
          image: '@water',
          body: [
            'River Valley Water has selected Lumenvale Water & Environment as its partner for a ten-year renewal programme.',
            'The work covers three treatment works, smart metering for 210,000 homes and a leakage programme that uses acoustic sensors to find leaks before they surface.',
          ],
        },
        {
          key: 'graduate-programme-2027',
          title: 'Applications open for our 2027 graduate programme',
          daysAgo: 41,
          summary: 'Two-year rotations across engineering, data and project delivery, in six countries.',
          image: '@digital',
          body: [
            'Applications are now open for the Lumenvale graduate programme starting in September 2027.',
            'Graduates rotate through three of our businesses over two years, with a mentor in each and a project they own from the first month.',
          ],
        },
      ],
    },
    pages: [
      {
        key: 'home',
        path: '/',
        title: 'Infrastructure that keeps cities moving',
        pageType: 'home',
        seo: { description: 'Lumenvale Group is a fictional engineering and infrastructure company, built to show what a Skewstone corporate site looks like.' },
        sections: [
          { type: 'Hero', props: { heading: 'Infrastructure that keeps cities moving', subheading: 'Energy, logistics, water and digital networks, designed and run by one team.', image: shot('hero'), cta: { label: 'What we do', href: '/services' }, tone: 'primary', mode: 'image', size: 'tall' } },
          {
            type: 'Stats',
            props: {
              heading: 'Lumenvale at a glance',
              items: [
                { value: '14,200', label: 'people across six countries' },
                { value: '310', label: 'projects in delivery' },
                { value: '31%', label: 'lower operational emissions since 2022' },
                { value: '1958', label: 'founded as a bridge works' },
              ],
            },
          },
          {
            type: 'CardGrid',
            props: {
              heading: 'Four businesses, one way of working',
              cards: [
                { title: 'Energy Systems', text: 'Heat networks, grid connections and storage for cities that want to use the energy they already make.', image: shot('energy'), link: { label: 'Energy Systems', href: '/services' } },
                { title: 'Smart Logistics', text: 'Rail-connected hubs and electric last-mile fleets that take freight off the road.', image: shot('logistics'), link: { label: 'Smart Logistics', href: '/services' } },
                { title: 'Water & Environment', text: 'Treatment works, smart metering and leakage programmes for growing regions.', image: shot('water'), link: { label: 'Water & Environment', href: '/services' } },
                { title: 'Digital Infrastructure', text: 'The software and sensors that run it all, built and operated in-house.', image: shot('digital'), link: { label: 'Digital Infrastructure', href: '/services' } },
              ],
            },
          },
          {
            type: 'TextAndImage',
            props: {
              heading: 'Built to last, run to improve',
              content: textDoc(['We design, build and then operate what we build, so the people who planned a project are still there when it is running.', 'That loop is how a 1958 bridge works became an infrastructure group trusted by cities in six countries.']),
              image: shot('people'),
              layout: 'image-left',
            },
          },
          { type: 'CardGrid', props: { heading: 'Latest news', cards: newsCards(3), background: 'card' } },
          { type: 'CallToAction', props: { heading: 'Planning something big?', text: 'Tell us about your project and a delivery lead will be in touch within two working days.', button: { label: 'Contact us', href: '/contact' }, tone: 'accent' } },
        ],
      },
      {
        key: 'about',
        path: '/about',
        title: 'About Lumenvale',
        pageType: 'standard',
        seo: { description: 'Who we are, how we work and the people who lead Lumenvale Group.' },
        sections: [
          { type: 'Hero', props: { heading: 'About Lumenvale', subheading: 'From a riverside bridge works to an infrastructure group in six countries.', image: shot('people'), tone: 'primary', mode: 'image', size: 'medium' } },
          { type: 'RichText', props: { content: textDoc(['Lumenvale began in 1958 as a small works building footbridges. Today our four businesses design, build and operate the systems cities depend on.', 'We are owned by our employees and a long-term infrastructure trust, which lets us take the long view on every project.']) } },
          { type: 'Quote', props: { text: 'Our job is to make the things nobody notices work beautifully for fifty years.', attribution: 'Margit Ellstrom, Chief Executive' } },
          {
            type: 'CardGrid',
            props: {
              heading: 'Leadership',
              cards: [
                { title: 'Margit Ellstrom', text: 'Chief Executive. Joined as a graduate engineer in 1996.' },
                { title: 'Ines Okafor', text: 'Managing Director, Energy Systems.' },
                { title: 'Tomas Reyes', text: 'Managing Director, Smart Logistics.' },
                { title: 'Priya Natarajan', text: 'Chief Digital Officer.' },
              ],
              background: 'card',
            },
          },
        ],
      },
      {
        key: 'services',
        path: '/services',
        title: 'What we do',
        pageType: 'standard',
        seo: { description: 'Energy systems, smart logistics, water and environment, and digital infrastructure.' },
        sections: [
          { type: 'Hero', props: { heading: 'What we do', subheading: 'Four businesses that plan, build and run the infrastructure of everyday life.', image: shot('hero'), tone: 'primary', mode: 'image', size: 'medium' } },
          { type: 'TextAndImage', props: { heading: 'Energy Systems', content: textDoc(['District heat networks, grid connections, battery storage and the controls that tie them together.']), image: shot('energy'), layout: 'image-right' } },
          { type: 'TextAndImage', props: { heading: 'Smart Logistics', content: textDoc(['Rail-connected logistics hubs, electric fleet depots and the slot-booking software that keeps them flowing.']), image: shot('logistics'), layout: 'image-left' } },
          { type: 'TextAndImage', props: { heading: 'Water & Environment', content: textDoc(['Treatment works, smart metering and leakage programmes, from first survey to long-term operation.']), image: shot('water'), layout: 'image-right' } },
          { type: 'TextAndImage', props: { heading: 'Digital Infrastructure', content: textDoc(['Sensors, data platforms and operations software, built in-house and run around the clock.']), image: shot('digital'), layout: 'image-left' } },
          { type: 'CallToAction', props: { heading: 'Talk to a delivery lead', button: { label: 'Contact us', href: '/contact' }, tone: 'accent' } },
        ],
      },
      {
        key: 'news',
        path: '/news',
        title: 'News',
        pageType: 'standard',
        seo: { description: 'News and announcements from Lumenvale Group.' },
        sections: [
          { type: 'Hero', props: { heading: 'News', subheading: 'Projects, people and announcements from across Lumenvale.', image: shot('logistics'), tone: 'primary', mode: 'image', size: 'short' } },
          { type: 'CardGrid', props: { heading: 'Latest stories', cards: newsCards() } },
        ],
      },
      {
        key: 'contact',
        path: '/contact',
        title: 'Contact',
        pageType: 'standard',
        seo: { description: 'Contact Lumenvale Group: offices, press and careers.' },
        sections: [
          { type: 'Hero', props: { heading: 'Contact us', subheading: 'New projects, press, careers or anything else.', image: shot('water'), tone: 'primary', mode: 'image', size: 'short' } },
          {
            type: 'CardGrid',
            props: {
              heading: 'Offices',
              cards: [
                { title: 'Head office', text: '1 Meridian Quay, Lumenvale. hello@lumenvale.example. 01632 960 400.' },
                { title: 'Press office', text: 'press@lumenvale.example. 01632 960 410.' },
                { title: 'Careers', text: 'careers@lumenvale.example. Graduate applications open now.' },
              ],
            },
          },
          { type: 'RichText', props: { content: textDoc(['Lumenvale Group is a fictional company made for the Skewstone public demo. These addresses and numbers are reserved for examples and do not reach anyone.']) } },
        ],
      },
    ],
  },
}

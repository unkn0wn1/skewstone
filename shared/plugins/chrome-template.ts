// Header and footer templates. The field tree is the render context: every {{path}} and {{#section}} is checked
// against it, the same way a section template is checked against its props.
import type { CompiledField } from './schema-subset'
import { SOCIAL_NETWORKS } from '../site-parts'
import { compileTemplate, type CompiledTemplate } from './template'

export type ChromeSlot = 'header' | 'footer'

const str = (name: string): CompiledField => ({ name, type: 'string' })
const bool = (name: string): CompiledField => ({ name, type: 'boolean' })
const obj = (name: string, children: CompiledField[]): CompiledField => ({ name, type: 'object', children })
const list = (name: string, children: CompiledField[]): CompiledField => ({ name, type: 'list', children })
const choice = (name: string, options: readonly string[]): CompiledField => ({ name, type: 'enum', options: [...options] })

const childFields: CompiledField[] = [
  str('id'),
  str('label'),
  str('href'),
  bool('active'),
  bool('featured'),
  { name: 'image', type: 'image' },
]

const itemFields: CompiledField[] = [
  str('id'),
  str('label'),
  str('href'),
  bool('hasHref'),
  bool('highlight'),
  bool('active'),
  bool('hasChildren'),
  list('children', childFields),
]

function menuList(name: string): CompiledField {
  return list(name, itemFields)
}

function siteFields(): CompiledField {
  return obj('site', [
    str('name'),
    str('tagline'),
    str('homeUrl'),
    str('origin'),
    { name: 'logo', type: 'image' },
    { name: 'darkLogo', type: 'image' },
    bool('hasLogo'),
  ])
}

function pageFields(): CompiledField {
  return obj('page', [str('path'), str('title'), bool('isHome')])
}

function headerFields(): CompiledField {
  return obj('header', [
    choice('style', ['simple', 'centred', 'mega', 'hamburger']),
    choice('appearance', ['light', 'dark']),
    bool('overHero'),
    bool('search'),
    str('menuKey'),
    str('utilityMenuKey'),
    obj('cta', [str('label'), str('href'), str('icon')]),
    obj('utility', [str('label'), str('href'), str('icon')]),
  ])
}

function footerFields(): CompiledField {
  return obj('footer', [
    choice('appearance', ['light', 'dark']),
    choice('layout', ['simple', 'columns']),
    str('charityNumber'),
    str('contactTitle'),
    str('linksTitle'),
    str('legalText'),
    obj('tagline', [str('lead'), str('accent')]),
    obj('contact', [str('email'), str('phone'), str('address')]),
    list('social', [choice('network', SOCIAL_NETWORKS), str('url'), str('label')]),
    { name: 'text', type: 'richtext' },
  ])
}

function menuFields(): CompiledField {
  return obj('menus', [
    menuList('primary'),
    menuList('utility'),
    menuList('links'),
    menuList('legal'),
    list('extra', [str('key'), str('title'), list('items', itemFields)]),
  ])
}

/** The fields a chrome template may read. `settings` is the plugin's own settings object. */
export function chromeContextFields(slot: ChromeSlot, settings: CompiledField[] = []): CompiledField[] {
  return [
    siteFields(),
    pageFields(),
    slot === 'header' ? headerFields() : footerFields(),
    menuFields(),
    obj('settings', settings),
  ]
}

export function compileChromeTemplate(source: string, input: { slot: ChromeSlot; settings?: CompiledField[] }): CompiledTemplate {
  return compileTemplate(source, {
    fields: chromeContextFields(input.slot, input.settings ?? []),
    computed: [],
    surface: 'chrome',
  })
}

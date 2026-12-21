import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import { checkPluginFiles } from '../shared/plugins/check'
import { computeMatchFill, computeMoney, computePercent, computeSvgScale, evaluateComputed } from '../shared/plugins/compute'
import type { ComputedField } from '../shared/plugins/manifest'
import { compileObjectSchema, type CompiledField } from '../shared/plugins/schema-subset'
import {
  compileTemplate,
  TemplateRejected,
  type CompiledTemplate,
  type TemplateData,
  type TemplateHooks,
  type TemplateSetting,
} from '../shared/plugins/template'
import { coreRangeFor } from '../shared/plugins/semver'
import { fixtureCoreRange, syntaxCoreRange } from './plugin-core-range'

const heading: CompiledField = { name: 'heading', type: 'string' }
const note: CompiledField = { name: 'note', type: 'string' }
const amounts: CompiledField[] = [
  { name: 'raised', type: 'string' },
  { name: 'matched', type: 'string' },
  { name: 'goal', type: 'string' },
  { name: 'currency', type: 'string' },
  { name: 'code', type: 'string' },
]
const lists: CompiledField[] = [
  { name: 'a', type: 'list', children: [{ name: 'name', type: 'string' }] },
  { name: 'b', type: 'list', children: [{ name: 'name', type: 'string' }] },
  { name: 'items', type: 'list', children: [{ name: 'name', type: 'string' }] },
  { name: 'show', type: 'boolean' },
  { name: 'label', type: 'string' },
  { name: 'link', type: 'string' },
  { name: 'tone', type: 'string' },
]
const fill: ComputedField = { name: 'fill', op: 'match-fill', args: ['raised', 'matched', 'goal', 14, 304] }

const hooks: TemplateHooks = {
  richtext: () => h('strong', 'marked'),
  image: (_value, slot) => h('img', { alt: 'photo', src: '/media/sample.webp', width: slot.width, height: slot.height }),
  link: (value, plain) => {
    if (!value || typeof value !== 'object') return null
    const label = (value as { label?: unknown }).label
    const href = (value as { href?: unknown }).href
    if (typeof label !== 'string' || typeof href !== 'string') return null
    return h('a', plain ? { href } : { class: 'btn', href }, label)
  },
}

function reject(source: string, fields: CompiledField[] = [heading], computed: ComputedField[] = [], settings?: TemplateSetting[]): TemplateRejected {
  try {
    compileTemplate(source, { fields, computed, settings })
  } catch (error) {
    expect(error).toBeInstanceOf(TemplateRejected)
    if (!(error instanceof TemplateRejected)) throw error
    return error
  }
  throw new Error('expected a template rejection')
}

function expectReject(source: string, message: string, fields?: CompiledField[], computed?: ComputedField[], settings?: TemplateSetting[]) {
  const error = reject(source, fields, computed, settings)
  expect(error.line).toBeGreaterThan(0)
  expect(error.column).toBeGreaterThan(0)
  expect(error.message).toBe(message)
  expect(error.message).not.toContain('MARKER')
  expect(error.message.length).toBeLessThan(240)
}

async function htmlOf(render: CompiledTemplate, data: Partial<TemplateData> = {}, used: TemplateHooks = hooks): Promise<string> {
  const vnode = render(
    {
      props: data.props ?? {},
      computed: data.computed ?? {},
      settings: data.settings ?? {},
      sectionId: data.sectionId ?? 'b_x',
      blockSlug: data.blockSlug ?? 'hello-note-note',
    },
    used,
  )
  const app = createSSRApp(defineComponent({ name: 'PluginTemplate', setup: () => () => vnode }))
  return renderToString(app)
}

async function draw(source: string, opts: { fields?: CompiledField[]; computed?: ComputedField[]; settings?: TemplateSetting[]; data?: Partial<TemplateData>; hooks?: TemplateHooks; imageSlots?: Record<string, { width: number; height: number }> } = {}) {
  const render = compileTemplate(source, { fields: opts.fields ?? [heading], computed: opts.computed ?? [], settings: opts.settings, imageSlots: opts.imageSlots })
  return htmlOf(render, opts.data, opts.hooks)
}

describe('plugin computed values', () => {
  it('clamps percent and svg-scale and formats money from the currency prop', () => {
    expect(computePercent(250, 100)).toBe(100)
    expect(computePercent('nope', 10)).toBe(0)
    expect(computePercent(1, 2)).toBe(50)
    expect(computeSvgScale(3, 2, 10)).toBe(10)
    expect(computeSvgScale(1, 4, 10)).toBe(3)
    expect(computeSvgScale(1, 0, 10)).toBe(0)
    expect(computeSvgScale('nope', 1, 10)).toBe(0)
    expect(computeMoney('12', '£')).toBe('£12')
    expect(computeMoney('12', '')).toBe('12')
    const money = evaluateComputed([{ name: 'label', op: 'money', args: ['amount'] }], { amount: '12', currency: '£' })
    expect(money.label).toBe('£12')
    const coded = evaluateComputed([{ name: 'label', op: 'money', args: ['amount', 'code'] }], { amount: '12', code: 'USD', currency: '£' })
    expect(coded.label).toBe('USD12')
    const blank = evaluateComputed([{ name: 'label', op: 'money', args: ['amount'] }], { amount: '12' })
    expect(blank.label).toBe('12')
  })

  it('matches the thermometer tube and stores 0 when a computed value cannot be parsed', () => {
    expect(computeMatchFill(5000, 2500, 10000, 14, 304)).toEqual({ hD: 145, hM: 73, yD: 159, yM: 86, percent: 75 })
    expect(computeMatchFill(100, 100, 100, 14, 304)).toEqual({ hD: 290, hM: 0, yD: 14, yM: 14, percent: 100 })
    expect(computeMatchFill(5, 5, 0, 14, 304)).toEqual({ hD: 0, hM: 0, yD: 304, yM: 304, percent: 0 })
    expect(computeMatchFill('nope', 'nope', 'nope', 14, 304)).toEqual({ hD: 0, hM: 0, yD: 304, yM: 304, percent: 0 })
    const values = evaluateComputed(
      [
        { name: 'sum', op: 'add', args: ['raised', 'matched'] },
        { name: 'left', op: 'subtract', args: ['goal', 'raised'] },
        { name: 'low', op: 'min', args: ['raised', 'matched'] },
        { name: 'pct', op: 'percent', args: ['sum', 'goal'] },
        { name: 'broken', op: 'percent', args: [] },
        fill,
      ],
      { raised: '5000', matched: '2500', goal: '10000' },
    )
    expect(values.sum).toBe(7500)
    expect(values.left).toBe(5000)
    expect(values.low).toBe(2500)
    expect(values.pct).toBe(75)
    expect(values.broken).toBe(0)
    expect(values.fill).toEqual({ hD: 145, hM: 73, yD: 159, yM: 86, percent: 75 })
    expect(evaluateComputed([{ name: 'down', op: 'subtract', args: ['raised', 'goal'] }], { raised: '5', goal: '8' }).down).toBe(0)
  })
})

describe('plugin templates', () => {
  it('escapes prop text and leaves helper output as elements', async () => {
    const html = await draw('<section><p>{{heading}}</p><p>{{note}}</p>{{richtext body}}</section>', {
      fields: [heading, note, { name: 'body', type: 'richtext' }],
      data: { props: { heading: '<script>', note: '</style>', body: { type: 'doc', content: [] } } },
    })
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('&lt;/style&gt;')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('</style>')
    expect(html).toContain('<strong>marked</strong>')
    expect(html).not.toContain('&lt;strong&gt;')
  })

  it('sets aria-label from a text field', async () => {
    const html = await draw('<section><div role="region" aria-label="{{heading}}">Hi</div></section>', {
      data: { props: { heading: 'Snapshots from our rescues' } },
    })
    expect(html).toContain('aria-label="Snapshots from our rescues"')
    expectReject('<section><div role="region" aria-label="{{count}}">Hi</div></section>', 'This value must be text.', [
      { name: 'count', type: 'number' },
    ])
  })

  it('rejects unsafe tags, attributes, raw HTML, nested lists and external urls', () => {
    const tags = ['script', 'iframe', 'foreignObject', 'use', 'image', 'a', 'style', 'object', 'embed', 'form', 'input', 'button', 'animate', 'set', 'filter', 'link', 'meta']
    for (const tag of tags) {
      expectReject(`<section><${tag}>MARKER</${tag}></section>`, `The tag "${tag}" is not allowed.`)
      expectReject(`<svg viewBox="0 0 10 10"><${tag}>MARKER</${tag}></svg>`, `The tag "${tag}" is not allowed.`, [])
    }
    for (const attr of ['onclick', 'onfocus']) {
      expectReject(`<section ${attr}="MARKER">Hi</section>`, `The attribute "${attr}" is not allowed on section. Event handlers are not allowed.`)
    }
    expectReject('<section style="MARKER">Hi</section>', 'The attribute "style" is not allowed on section. Inline style is not allowed.')
    for (const attr of ['href', 'src', 'srcset', 'formaction']) {
      expectReject(`<section ${attr}="MARKER">Hi</section>`, `The attribute "${attr}" is not allowed on section.`)
    }
    expectReject('<svg viewBox="0 0 10 10"><rect clip-path="url(https://evil.example/MARKER)" width="10" height="10"></rect></svg>', 'Only a local reference is allowed here.', [])
    expectReject('<svg viewBox="0 0 10 10"><rect clip-path="url( https://evil.example/MARKER )" width="10" height="10"></rect></svg>', 'Only a local reference is allowed here.', [])
    expectReject('<svg viewBox="0 0 10 10"><rect clip-path="javascript:MARKER" width="10" height="10"></rect></svg>', 'Only a local reference is allowed here.', [])
    expectReject('<section>{{{heading}}}MARKER</section>', 'This template cannot include raw HTML.')
    expectReject('<section>One</section><p>MARKER</p>', 'Use one root element.')
    expectReject('<ul>{{#a}}<li>{{#b}}MARKER{{/b}}</li>{{/a}}</ul>', 'A list cannot contain another list.', lists)
    expectReject('<ul>{{#a}}<li>{{^name}}{{#b}}MARKER{{/b}}{{/name}}</li>{{/a}}</ul>', 'A list cannot contain another list.', lists)
    expectReject('<section class="one" class="MARKER">Hi</section>', 'The attribute "class" is repeated.')
    expectReject('<section><p>MARKER', 'Close the <p> tag.')
    expectReject('<section><p>MARKER</div></section>', 'The closing tag </div> does not match <p>.')
    expectReject('<section>{{#items}}<span>MARKER</span>', 'Close the {{#items}} section.', lists)
    expectReject('<section>{{/items}}MARKER</section>', 'The closing tag {{/items}} does not match an open section.', lists)
    expectReject('<section><div id="tube"></div><div id="tube">MARKER</div></section>', 'This id is already used.', [])
    expectReject('<section>{{#items}}<div id="tube">MARKER</div>{{/items}}</section>', 'An id cannot sit inside a list.', lists)
    expectReject('<section class="bad!">MARKER</section>', 'The class "bad!" is not valid. Use letters, numbers, _, : or -.')
    expectReject('<p>{{fill}}</p>', 'This value cannot be shown as text.', amounts, [fill])
    expectReject('<p>{{missing}}</p>', 'This field is not on the block.')
    expectReject('<p>{{svg-scale raised goal 0}}</p>', 'This helper is not valid.', amounts)
    expectReject('<p>{{svg-scale raised goal 2001}}</p>', 'This helper is not valid.', amounts)
  })

  it('renders a local clip path with a different id on each section', async () => {
    const source = '<svg viewBox="0 0 10 10"><rect clip-path="url(#tube)" width="10" height="10"></rect><defs><clipPath id="tube"><rect width="10" height="10"></rect></clipPath></defs></svg>'
    const render = compileTemplate(source, { fields: [], computed: [] })
    const first = await htmlOf(render, { sectionId: 'b_x', blockSlug: 'hello-note-note' })
    const second = await htmlOf(render, { sectionId: 'b_tube0002', blockSlug: 'hello-note-note' })
    expect(first).toContain('id="phello-note-note-b_x-tube"')
    expect(first).toContain('url(#phello-note-note-b_x-tube)')
    expect(second).toContain('url(#phello-note-note-b_tube0002-tube)')
    expect(first).not.toContain('b_tube0002')
    expect(second).not.toContain('phello-note-note-b_x-tube')
  })

  it('renders lists, inverses, money, clamps and match-fill numbers', async () => {
    const listed = await draw('<ul>{{#items}}<li>{{name}}</li>{{/items}}{{^items}}<li>None</li>{{/items}}</ul>', {
      fields: lists,
      data: { props: { name: 'Block', items: [{ name: 'Ada' }, {}, 'skip', null] } },
    })
    expect(listed).toContain('<li>Ada</li>')
    expect(listed).toContain('<li>Block</li>')
    expect(listed).not.toContain('skip')
    expect(listed).not.toContain('None')
    const empty = await draw('<ul>{{#items}}<li>{{name}}</li>{{/items}}{{^items}}<li>None</li>{{/items}}</ul>', {
      fields: lists,
      data: { props: { items: [] } },
    })
    expect(empty).toContain('None')
    const inverse = await draw('<section>{{^show}}<ul>{{#items}}<li>{{name}}</li>{{/items}}</ul>{{/show}}</section>', {
      fields: lists,
      data: { props: { show: false, items: [{ name: 'Ada' }] } },
    })
    expect(inverse).toContain('Ada')
    const hidden = await draw('<section>{{^show}}<p>Hidden</p>{{/show}}{{#label}}<em>Yes</em>{{/label}}</section>', {
      fields: lists,
      data: { props: { show: true, label: 'Hi' } },
    })
    expect(hidden).not.toContain('Hidden')
    expect(hidden).toContain('<em>Yes</em>')
    const comment = await draw('<p>{{! MARKER }}{{heading}}</p>', { data: { props: { heading: 'Hello' } } })
    expect(comment).toContain('Hello')
    expect(comment).not.toContain('MARKER')
    const linked = await draw('<p>{{link}}</p>', { fields: lists, data: { props: { link: 'Read' } } })
    expect(linked).toContain('Read')
    const money = await draw('<section><p>{{money raised}}</p><p>{{money raised code}}</p></section>', {
      fields: amounts,
      data: { props: { raised: '12', currency: '£', code: 'USD' } },
    })
    expect(money).toContain('£12')
    expect(money).toContain('USD12')
    const clamped = await draw('<section><p>{{percent raised goal}}</p><p>{{svg-scale raised goal 10}}</p></section>', {
      fields: amounts,
      data: { props: { raised: '250', goal: '100' } },
    })
    expect(clamped).toContain('>100<')
    expect(clamped).toContain('>10<')
    const tube = await draw('<svg viewBox="0 0 20 320"><rect x="0" y="{{fill.yD}}" width="10" height="{{fill.hD}}"></rect></svg>', {
      fields: amounts,
      computed: [fill],
      data: {
        props: { raised: '5000', matched: '2500', goal: '10000' },
        computed: evaluateComputed([fill], { raised: '5000', matched: '2500', goal: '10000' }),
      },
    })
    expect(tube).toContain('y="159"')
    expect(tube).toContain('height="145"')
    const tone = await draw('<p>{{tone}}</p>', {
      fields: [{ name: 'tone', type: 'string' }],
      data: { props: { tone: 'From the block' }, settings: { tone: 'From the setting' } },
    })
    expect(tone).toContain('From the block')
    expect(tone).not.toContain('From the setting')
    const setting = await draw('<p>{{tone}}</p>', {
      fields: [],
      settings: [{ name: 'tone', type: 'string' }],
      data: { settings: { tone: 'From the setting' } },
    })
    expect(setting).toContain('From the setting')
    compileTemplate('<p>{{svg-scale raised goal 1}}</p>', { fields: amounts, computed: [] })
    compileTemplate('<p>{{svg-scale raised goal 2000}}</p>', { fields: amounts, computed: [] })
    const slots = { seen: { width: 0, height: 0 } }
    await draw('<div>{{image photo}}</div>', {
      fields: [{ name: 'photo', type: 'image' }],
      imageSlots: { photo: { width: 640, height: 480 } },
      hooks: { ...hooks, image: (_value, slot) => { slots.seen = slot; return h('img', { alt: 'photo', src: '/media/sample.webp' }) } },
      data: { props: { photo: { media: 'med_00000000000000000000000001', alt: 'A dog' } } },
    })
    expect(slots.seen).toEqual({ width: 640, height: 480 })
  })

  it('draws badge logos and links from settings', async () => {
    const badges: CompiledField = {
      name: 'badges',
      type: 'list',
      children: [
        { name: 'logo', type: 'image' },
        { name: 'name', type: 'string' },
        { name: 'more', type: 'link' },
      ],
    }
    const html = await draw('<ul>{{#badges}}<li>{{image logo}}<span>{{name}}</span>{{textlink more}}</li>{{/badges}}</ul>', {
      fields: [],
      settings: [badges],
      imageSlots: { 'badges.logo': { width: 160, height: 80 } },
      data: {
        settings: {
          badges: [{
            logo: { media: 'med_00000000000000000000000001', alt: 'Gift Aid' },
            name: 'Gift Aid',
            more: { label: 'Gift Aid', href: '/gift-aid' },
          }],
        },
      },
    })
    expect(html).toContain('width="160"')
    expect(html).toContain('height="80"')
    expect(html).toContain('>Gift Aid<')
    expect(html).toContain('href="/gift-aid"')
    expectReject('<ul>{{#badges}}<li class="tone-{{tone}}">{{name}}</li>{{/badges}}</ul>', 'The field tone is not a choice.', [], [], [badges, { name: 'tone', type: 'enum', options: ['plain'] }])
  })

  it('draws a plain link with the same address check as a button', async () => {
    const more: CompiledField = { name: 'more', type: 'link' }
    const html = await draw('<p>{{link more}}{{textlink more}}</p>', {
      fields: [more],
      data: { props: { more: { label: 'Read', href: '/work' } } },
    })
    expect(html).toContain('<a class="btn" href="/work">Read</a>')
    expect(html).toContain('<a href="/work">Read</a>')
    expectReject('<p>{{textlink heading}}</p>', 'This field is not on the block.')
    expectReject('<progress value="{{textlink more}}"></progress>', 'This value cannot be shown as text.', [more])
  })

  it('keeps an image, link, rich text or number only when it is present', async () => {
    const fields: CompiledField[] = [
      { name: 'photo', type: 'image' },
      { name: 'more', type: 'link' },
      { name: 'note', type: 'richtext' },
      { name: 'count', type: 'number' },
      { name: 'card', type: 'object', children: [{ name: 'layout', type: 'enum', options: ['split'] }] },
    ]
    const source = '<section>{{#photo}}<figure>{{image photo}}</figure>{{/photo}}{{^photo}}<p>No photo</p>{{/photo}}{{#more}}{{textlink more}}{{/more}}{{^more}}<p>No link</p>{{/more}}{{#note}}{{richtext note}}{{/note}}{{#count}}<em>{{count}}</em>{{/count}}{{^count}}<small>Missing</small>{{/count}}</section>'
    const present = await draw(source, {
      fields,
      data: {
        props: {
          photo: { media: 'med_00000000000000000000000001', alt: 'A dog' },
          more: { label: 'Read', href: '/work' },
          note: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A note' }] }] },
          count: 0,
        },
      },
    })
    expect(present).toContain('<figure>')
    expect(present).not.toContain('No photo')
    expect(present).toContain('<a href="/work">Read</a>')
    expect(present).not.toContain('No link')
    expect(present).toContain('<strong>marked</strong>')
    expect(present).toContain('<em>0</em>')
    expect(present).not.toContain('Missing')
    const absent = await draw(source, {
      fields,
      data: {
        props: {
          photo: { media: '' },
          more: { label: 'Read', href: 'javascript:MARKER' },
          note: { type: 'doc', content: [] },
          count: Number.NaN,
        },
      },
    })
    expect(absent).toContain('No photo')
    expect(absent).not.toContain('<figure>')
    expect(absent).toContain('No link')
    expect(absent).not.toContain('MARKER')
    expect(absent).not.toContain('<strong>')
    expect(absent).toContain('<small>Missing</small>')
    const inside = await draw('<ul>{{#items}}<li>{{#url}}{{textlink url}}{{/url}}{{^url}}<span>Plain</span>{{/url}}</li>{{/items}}</ul>', {
      fields: [{ name: 'items', type: 'list', children: [{ name: 'url', type: 'link' }] }],
      data: { props: { items: [{ url: { label: 'Ada', href: '/ada' } }, {}] } },
    })
    expect(inside).toContain('<a href="/ada">Ada</a>')
    expect(inside).toContain('Plain')
    expectReject('<section>{{#card}}<p>Nope</p>{{/card}}</section>', 'This field is not on the block.', fields)
    expectReject('<section>{{#fill}}<p>Nope</p>{{/fill}}</section>', 'This field is not on the block.', amounts, [fill])
    compileTemplate('<section>{{#show}}<div id="tube"></div>{{#items}}<span>{{name}}</span>{{/items}}{{/show}}</section>', { fields: lists, computed: [] })
    expectReject('<section>{{#photo}}<div id="tube"></div>{{/photo}}{{#items}}<div id="row">x</div>{{/items}}</section>', 'An id cannot sit inside a list.', [
      { name: 'photo', type: 'image' },
      { name: 'items', type: 'list', children: [{ name: 'name', type: 'string' }] },
    ])
  })
})

const layoutChoice: CompiledField = { name: 'layout', type: 'enum', options: ['split', 'stack'] }
const layoutProps = {
  type: 'object',
  fields: {
    heading: { type: 'string', max: 80, required: true },
    layout: { type: 'enum', options: ['split', 'stack'], required: true },
  },
}

function layoutPackage(template: string, fields: Record<string, unknown>, example: Record<string, unknown>, sitebuilder = fixtureCoreRange) {
  return {
    'plugin.json': JSON.stringify({
      id: 'layout-note',
      name: 'Layout note',
      version: '1.0.0',
      sitebuilder,
      permissions: ['blocks'],
      csp: { img: [], frame: [], script: [], connect: [], font: [] },
      blocks: [{
        type: 'Note',
        v: 1,
        label: 'Note',
        category: 'Text',
        props: { type: 'object', fields },
        template: 'note.html',
        example,
      }],
    }),
    'note.html': template,
  }
}

function templateIssue(template: string, fields: Record<string, unknown>, example: Record<string, unknown>): string {
  const checked = checkPluginFiles(layoutPackage(template, fields, example))
  expect(checked.ok).toBe(false)
  if (checked.ok) throw new Error('expected the manifest check to fail')
  const issue = checked.issues.find((item) => item.path === 'note.html')
  expect(issue?.message).toMatch(/^Line \d+, column \d+: /)
  return issue?.message ?? ''
}

describe('enum class binding', () => {
  it('renders the prefix plus the chosen option, and escapes the value', async () => {
    const compiled = compileObjectSchema(layoutProps, { path: 'props', mode: 'block' })
    expect(compiled.issues).toEqual([])
    expect(compiled.fields.find((field) => field.name === 'layout')?.options).toEqual(['split', 'stack'])
    const html = await draw('<section class="layout-{{layout}}"><p>{{heading}}</p></section>', {
      fields: compiled.fields,
      data: { props: { layout: 'stack', heading: 'Hi & <there>' } },
    })
    expect(html).toContain('class="layout-stack"')
    expect(html).toContain('Hi &amp; &lt;there&gt;')
    expect(html).not.toContain('class="layout-split"')
    const hostile = await draw('<section class="layout-{{layout}}"></section>', {
      fields: compiled.fields,
      data: { props: { layout: 'a<b"&c' } },
    })
    expect(hostile).toContain('class="layout-a&lt;b&quot;&amp;c"')
    expect(hostile).not.toContain('<b')
    const missing = await draw('<section class="layout-{{layout}}"></section>', {
      fields: [layoutChoice],
      data: { props: {} },
    })
    expect(missing).toContain('class="layout-"')
    const grouped = await draw('<section class="box-{{card.layout}}"></section>', {
      fields: [{ name: 'card', type: 'object', children: [{ name: 'layout', type: 'enum', options: ['split', 'stack'] }] }],
      data: { props: { card: { layout: 'split' } } },
    })
    expect(grouped).toContain('class="box-split"')
    const listed = await draw('<ul>{{#items}}<li class="card-{{tone}}">{{name}}</li>{{/items}}</ul>', {
      fields: [{
        name: 'items',
        type: 'list',
        children: [
          { name: 'name', type: 'string' },
          { name: 'tone', type: 'enum', options: ['quiet', 'loud'] },
        ],
      }],
      data: { props: { items: [{ name: 'Ada', tone: 'loud' }] } },
    })
    expect(listed).toContain('class="card-loud"')
    expect(listed).toContain('Ada')
  })

  it('accepts the binding when the package is checked', () => {
    const checked = checkPluginFiles(layoutPackage(
      '<section class="layout-{{layout}}">{{heading}}</section>',
      layoutProps.fields,
      { heading: 'Hello', layout: 'split' },
    ))
    expect(checked.ok).toBe(true)
    const withPoster = checkPluginFiles(layoutPackage(
      '<section class="poster layout-{{layout}}">{{heading}}</section>',
      layoutProps.fields,
      { heading: 'Hello', layout: 'split' },
    ))
    expect(withPoster.ok).toBe(true)
  })

  it('rejects a non-enum, a bad option, two bindings, and a bare binding when the package is checked', () => {
    const headingOnly = { heading: { type: 'string', max: 80, required: true } }
    expect(templateIssue(
      '<section class="layout-{{heading}}">{{heading}}</section>',
      headingOnly,
      { heading: 'Hello' },
    )).toContain('The field heading is not a choice.')

    expect(templateIssue(
      '<section class="layout-{{layout}}">{{heading}}</section>',
      {
        heading: { type: 'string', max: 80, required: true },
        layout: { type: 'enum', options: ['split', 'not valid'], required: true },
      },
      { heading: 'Hello', layout: 'split' },
    )).toContain('The choice "not valid" on layout is not a valid class.')

    const two = {
      layout: { type: 'enum', options: ['split', 'stack'], required: true },
      tone: { type: 'enum', options: ['quiet', 'loud'], required: true },
    }
    expect(templateIssue(
      '<section class="box-{{layout}}{{tone}}"></section>',
      two,
      { layout: 'split', tone: 'quiet' },
    )).toContain('A class binding needs a prefix, as in tone-{{field}}.')

    // A class that is only a binding has no literal prefix, so it stays rejected.
    expect(templateIssue(
      '<section class="{{layout}}"></section>',
      { layout: { type: 'enum', options: ['split', 'stack'], required: true } },
      { layout: 'split' },
    )).toContain('A class cannot be only {{layout}}.')
  })

  it('renders several literal class tokens', async () => {
    const html = await draw('<section class="a b c"><p class="one two">Hi</p></section>')
    expect(html).toContain('class="a b c"')
    expect(html).toContain('class="one two"')
  })

  it('asks for core 0.4.1 when a class has several tokens', () => {
    const template = '<section class="a b c">Hi</section>'
    const fields = { heading: { type: 'string', max: 80 } }
    const old = checkPluginFiles(layoutPackage(template, fields, {}))
    expect(old.ok).toBe(false)
    if (!old.ok) {
      expect(old.issues).toContainEqual({ path: 'sitebuilder', message: `This template uses syntax from sitebuilder 0.4.1. Use a range like "${coreRangeFor('0.4.1')}".` })
    }
    const next = checkPluginFiles(layoutPackage(template, fields, {}, coreRangeFor('0.4.1')))
    expect(next.ok).toBe(true)
    const single = checkPluginFiles(layoutPackage('<section class="one">Hi</section>', fields, {}))
    expect(single.ok).toBe(true)
  })

  it('renders static classes beside one or more bindings', async () => {
    const tone: CompiledField = { name: 'tone', type: 'enum', options: ['quiet', 'loud'] }
    const html = await draw('<section class="index tone-{{tone}} tail row-{{layout}}"><p>Hi</p></section>', {
      fields: [layoutChoice, tone],
      data: { props: { tone: 'loud', layout: 'stack' } },
    })
    expect(html).toContain('class="index tone-loud tail row-stack"')
    const after = await draw('<section class="layout-{{layout}} extra"></section>', {
      fields: [layoutChoice],
      data: { props: { layout: 'split' } },
    })
    expect(after).toContain('class="layout-split extra"')
    const missing = await draw('<section class="hs tone-{{tone}} tail"></section>', {
      fields: [tone],
      data: { props: {} },
    })
    expect(missing).toContain('class="hs tone- tail"')
  })

  it('keeps every other class form rejected', () => {
    const tone: CompiledField = { name: 'tone', type: 'enum', options: ['quiet', 'loud'] }
    expectReject('<section class="layout-{{layout}}{{tone}}">Hi</section>', 'A class binding needs a prefix, as in tone-{{field}}.', [layoutChoice, tone])
    expectReject('<section class="{{layout}}">Hi</section>', 'A class cannot be only {{layout}}. Use a prefix, as in tone-{{layout}}.', [layoutChoice])
    expectReject('<section class="{{layout}}-box">Hi</section>', 'Only a whole {{field}} is allowed in class.', [layoutChoice])
    expectReject('<section id="pre-{{layout}}">Hi</section>', 'Only a whole {{field}} is allowed in id.', [layoutChoice])
    expectReject('<section class="not valid- {{layout}}">Hi</section>', 'A class binding needs a prefix, as in tone-{{field}}.', [layoutChoice])
    expectReject('<section class="hs {{tone}}">Hi</section>', 'A class binding needs a prefix, as in tone-{{field}}.', [tone])
    expectReject('<section class="tone-{{tone}}  layout-{{layout}}">Hi</section>', 'Separate class tokens with a single space.', [layoutChoice, tone])
    expectReject('<section class="tone-{{tone}} javascript:alert">Hi</section>', 'Only a local reference is allowed here.', [tone])
    expectReject('<section class="hs tone-{{heading}}">Hi</section>', 'The field heading is not a choice.')
    expectReject('<section class="javascript:{{layout}}">Hi</section>', 'Only a local reference is allowed here.', [layoutChoice])
    expectReject(
      '<section class="layout-{{layout}}">Hi</section>',
      'Only a local reference is allowed here.',
      [{ name: 'layout', type: 'enum', options: ['split', 'javascript:x'] }],
    )
    expectReject('<section class="layout-{{heading}}">Hi</section>', 'The field heading is not a choice.')
    expectReject('<section class="layout-{{missing}}">Hi</section>', 'This field is not on the block.', [layoutChoice])
    expectReject(
      '<section class="tone-{{tone}}">Hi</section>',
      'The field tone is not a choice.',
      [],
      [],
      [{ name: 'tone', type: 'enum' }],
    )
    const messy: CompiledField = { name: 'layout', type: 'enum', options: ['split', 'not valid'] }
    expectReject('<section class="layout-{{layout}}">Hi</section>', 'The choice "not valid" on layout is not a valid class.', [messy])
    const thirteen = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm'].map((token) => `${token}-{{layout}}`).join(' ')
    expectReject(`<section class="${thirteen}">Hi</section>`, 'A class can have at most 12 tokens.', [layoutChoice])
  })

  it('asks for core 0.3.1 when a template uses a plain link, a presence section or several class bindings', () => {
    const fields = {
      heading: { type: 'string', max: 80, required: true },
      tone: { type: 'enum', options: ['quiet', 'loud'], default: 'quiet' },
      more: { type: 'link' },
      count: { type: 'number' },
    }
    const example = { heading: 'Hello', more: { label: 'Read', href: '/work' }, count: 0 }
    const template = '<section class="tone-{{tone}} tail">{{#count}}<em>{{count}}</em>{{/count}}{{textlink more}}</section>'
    const old = checkPluginFiles(layoutPackage(template, fields, example))
    expect(old.ok).toBe(false)
    if (!old.ok) {
      expect(old.issues).toContainEqual({ path: 'sitebuilder', message: `This template uses syntax from sitebuilder 0.3.1. Use a range like "${syntaxCoreRange}".` })
      expect(JSON.stringify(old.issues).includes('>=0.1.0')).toBe(false)
    }
    const next = checkPluginFiles(layoutPackage(template, fields, example, syntaxCoreRange))
    expect(next.ok).toBe(true)
    const classic = checkPluginFiles(layoutPackage('<section>{{heading}}</section>', { heading: { type: 'string', max: 80, required: true } }, { heading: 'Hello' }, syntaxCoreRange))
    expect(classic.ok).toBe(true)
  })

  it('accepts a block enum default and refuses a default on other block fields', () => {
    const withDefault = checkPluginFiles(layoutPackage(
      '<section class="layout-{{layout}}">{{heading}}</section>',
      {
        heading: { type: 'string', max: 80, required: true },
        layout: { type: 'enum', options: ['split', 'stack'], default: 'split' },
      },
      { heading: 'Hello' },
    ))
    expect(withDefault.ok).toBe(true)
    const wrong = checkPluginFiles(layoutPackage(
      '<section>{{heading}}</section>',
      {
        heading: { type: 'string', max: 80, required: true },
        layout: { type: 'enum', options: ['split', 'stack'], default: 'nope' },
      },
      { heading: 'Hello', layout: 'split' },
    ))
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.issues).toContainEqual({ path: 'blocks.0.props.fields.layout.default', message: 'The default does not match this field.' })
    const onText = checkPluginFiles(layoutPackage(
      '<section>{{heading}}</section>',
      { heading: { type: 'string', max: 80, required: true, default: 'Hi' } },
      { heading: 'Hello' },
    ))
    expect(onText.ok).toBe(false)
    if (!onText.ok) expect(onText.issues.some((issue) => issue.message === 'This schema feature is not allowed.')).toBe(true)
  })
})

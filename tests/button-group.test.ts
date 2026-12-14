import { describe, expect, it } from 'vitest'
import { AppError } from '../server/services/errors'
import { renderPageHtml, type SiteRenderContext } from '../server/services/render'
import { findLinks, removeLinks } from '../shared/agent/content'
import { ButtonGroup } from '../shared/blocks/library'
import { fieldsForBlock } from '../app/utils/block-fields'
import { createDefaultRegistry } from '../shared/blocks/registry'
import { defaultBrandDoc } from '../shared/brand'
import { emptyPageDoc } from '../shared/page'
import { STARTER_TEMPLATES } from '../server/services/seed-data'
import { withLibraryBlockUpdates } from '../shared/templates'
import { BUTTON_ROW_CSS } from '../shared/theme-css'
import { callOperation, drain, world } from './agent-helpers'

const registry = createDefaultRegistry()
const REASON = 'The owner asked for two ways to help'

function block(props: Record<string, unknown>) {
  return { id: 'b_btngrp', type: 'ButtonGroup', v: 1, props }
}

function issues(props: Record<string, unknown>) {
  const res = registry.validate(block(props))
  expect(res.ok).toBe(false)
  return res.ok ? [] : res.issues
}

function site(overrides: Partial<SiteRenderContext> = {}): SiteRenderContext {
  return {
    name: 'Test charity',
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
    media: {},
    embeds: {},
    ...overrides,
  }
}

const sample = ButtonGroup.sample as Record<string, unknown>

async function htmlFor(props: Record<string, unknown>, theme?: 'default' | 'showcase') {
  const doc = emptyPageDoc('Help')
  doc.blocks = [block(props)]
  const brand = theme ? { ...defaultBrandDoc(), theme } : undefined
  return renderPageHtml({ doc, pageId: 'pg_help', versionId: 'ver_1', path: '/help', site: site(brand ? { brand } : {}) })
}

function buttonRow(html: string) {
  const start = html.indexOf('<ul class="btn-row"')
  const end = html.indexOf('</ul>', start)
  return html.slice(start, end + 5)
}

describe('button group validation', () => {
  it('accepts one to four buttons and the same links as other buttons', () => {
    expect(registry.validate(block(sample)).ok).toBe(true)
    for (const href of ['https://example.org/give', 'http://example.org/give', 'mailto:hello@example.org', 'tel:+441234567890', '/our-work', '#donate']) {
      const res = registry.validate(block({ buttons: [{ label: 'Give', href }] }))
      expect(res.ok, href).toBe(true)
      if (res.ok) expect(res.props.buttons).toEqual([{ label: 'Give', href, style: 'primary' }])
    }
    expect(registry.validate(block({ buttons: [{ label: 'A', href: '/a' }, { label: 'B', href: '/b', style: 'secondary' }, { label: 'C', href: '/c' }, { label: 'D', href: '/d', style: 'secondary' }] })).ok).toBe(true)
  })

  it('rejects a missing button, a fifth button, a bad link and an unknown style', () => {
    expect(issues({ buttons: [] }).some((issue) => issue.message.includes('at least one'))).toBe(true)
    expect(issues({ buttons: [{ label: 'A', href: '/a' }, { label: 'B', href: '/b' }, { label: 'C', href: '/c' }, { label: 'D', href: '/d' }, { label: 'E', href: '/e' }] }).some((issue) => issue.message.includes('at most four'))).toBe(true)
    expect(issues({ buttons: [{ label: '', href: '/a' }] }).some((issue) => issue.message.includes('Add the button text.'))).toBe(true)
    expect(issues({ buttons: [{ label: 'x'.repeat(41), href: '/a' }] }).some((issue) => issue.message.includes('under 40'))).toBe(true)
    expect(issues({ buttons: [{ label: 'Give', href: 'javascript:alert(1)' }] }).some((issue) => issue.message.includes('https://'))).toBe(true)
    expect(issues({ buttons: [{ label: 'Give', href: '/a', style: 'tertiary' }] }).length).toBeGreaterThan(0)
    expect(issues({ buttons: [{ label: 'Give', href: '/a', extra: true }] }).length).toBeGreaterThan(0)
  })

  it('describes a list of at most four buttons for the editor, with a style choice', () => {
    const fields = fieldsForBlock('ButtonGroup')
    const buttons = fields.find((field) => field.name === 'buttons')
    expect(buttons).toMatchObject({ kind: 'list', max: 4, label: 'Buttons' })
    const byName = Object.fromEntries((buttons?.item ?? []).map((field) => [field.name, field]))
    expect(byName.label).toMatchObject({ kind: 'text', max: 40, label: 'Label' })
    expect(byName.href).toMatchObject({ kind: 'text', label: 'Link' })
    expect(byName.style).toMatchObject({ kind: 'enum', options: ['primary', 'secondary'], label: 'Style' })
  })

  it('lets an older page type gain the section on read', () => {
    expect(STARTER_TEMPLATES.standard?.allowedBlocks).toContain('ButtonGroup')
    expect(STARTER_TEMPLATES.story?.allowedBlocks).toContain('ButtonGroup')
    const broad = withLibraryBlockUpdates({
      schemaVersion: 1,
      label: 'Standard',
      allowedBlocks: ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'Stats', 'CardGrid', 'CallToAction', 'FAQ', 'DonationEmbed', 'Embed'],
      requiredBlocks: [],
      startingBlocks: [],
    })
    expect(broad.allowedBlocks).toContain('ButtonGroup')
    const story = withLibraryBlockUpdates({
      schemaVersion: 1,
      label: 'Story',
      allowedBlocks: ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'CallToAction', 'DonationEmbed'],
      requiredBlocks: ['RichText'],
      startingBlocks: [],
    })
    expect(story.allowedBlocks).toContain('ButtonGroup')
    expect(story.allowedBlocks).not.toContain('StripeDonation')
  })
})

describe('button group rendering', () => {
  it('draws primary and secondary links, names the group from its heading, and escapes the label', async () => {
    const rendered = await htmlFor({
      heading: 'Ways to help',
      buttons: [
        { label: 'Donate <now> & then', href: '/donate' },
        { label: 'Volunteer', href: 'mailto:hello@example.org', style: 'secondary' },
      ],
    })
    expect(rendered.html).toContain('<h2 id="b_btngrp-heading">Ways to help</h2>')
    expect(rendered.html).toContain('<ul class="btn-row" aria-labelledby="b_btngrp-heading">')
    expect(rendered.html).toContain('<a class="btn" href="/donate">Donate &lt;now&gt; &amp; then</a>')
    expect(rendered.html).toContain('<a class="btn-secondary" href="mailto:hello@example.org">Volunteer</a>')
    expect(rendered.html).toContain(BUTTON_ROW_CSS)
    expect(rendered.html).not.toContain('<script')
    expect(rendered.csp).not.toContain('unsafe-inline')
  })

  it('uses the same button markup on the default theme and the showcase theme', async () => {
    const props = sample
    const plain = await htmlFor(props, 'default')
    const showcase = await htmlFor(props, 'showcase')
    expect(buttonRow(plain.html)).toBe(buttonRow(showcase.html))
    expect(buttonRow(plain.html)).toContain('class="btn"')
    expect(buttonRow(plain.html)).toContain('class="btn-secondary"')
    expect(plain.html).not.toContain(':where(.cta-band).tone-accent{background:radial-gradient')
    expect(showcase.html).toContain(':where(.cta-band).tone-accent{background:radial-gradient')
  })

  it('leaves the row sheet off a page that has no button group', async () => {
    const doc = emptyPageDoc('Note')
    doc.blocks = [{ id: 'b_note', type: 'RichText', v: 1, props: { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } } }]
    const rendered = await renderPageHtml({ doc, pageId: 'pg_note', versionId: 'ver_1', path: '/note', site: site() })
    expect(rendered.html).not.toContain('.btn-row{')
  })
})

describe('button group links', () => {
  it('treats each button as a removable button, including one with a style', () => {
    const props = {
      buttons: [
        { label: 'Donate', href: 'https://give.example.org/a' },
        { label: 'Volunteer', href: 'https://give.example.org/b', style: 'secondary' },
      ],
    }
    const hits = findLinks(props, 'block')
    expect(hits.map((hit) => hit.kind)).toEqual(['button', 'button'])
    expect(hits[1]!.removal).toEqual({ type: 'splice', arrayPath: ['buttons'], index: 1 })
    const removed = removeLinks(props, [hits[1]!])
    expect(removed.removed).toHaveLength(1)
    expect(removed.value.buttons).toEqual([{ label: 'Donate', href: 'https://give.example.org/a' }])
  })
})

describe('an agent adds a button group through the same op as the editor', () => {
  it('discovers the section, drafts it, publishes it and undoes the publish', async () => {
    const w = await world()
    const call = (name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as any
    const listed = call('list_components', { types: ['ButtonGroup'] })
    expect(listed.components[0]).toMatchObject({
      type: 'ButtonGroup',
      label: 'Button group',
      use_when: expect.stringContaining('two or more'),
    })
    expect(listed.components[0].props_schema.properties.buttons.maxItems).toBe(4)
    expect(call('list_page_types', {}).page_types.find((type: { key: string }) => type.key === 'standard').allowed_section_types).toContain('ButtonGroup')

    const before = call('get_page', { path: '/events' }).sections.map((section: { type: string }) => section.type)
    const added = call('add_component', { path: '/events', type: 'ButtonGroup', props: sample, reason: REASON })
    expect(added.change.status).toBe('open')
    expect(added.result.sections_now.map((section: { type: string }) => section.type)).toContain('ButtonGroup')

    try {
      call('add_component', { path: '/events', type: 'ButtonGroup', props: { buttons: [{ label: 'Bad', href: 'javascript:alert(1)' }] }, reason: REASON })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).code).toBe('validation_failed')
      expect((error as AppError).fields?.some((field) => field.message.includes('https://'))).toBe(true)
    }
    expect(call('get_page', { path: '/events' }).sections.filter((section: { type: string }) => section.type === 'ButtonGroup')).toHaveLength(1)

    call('publish_change', { change_id: added.change.id, reason: REASON })
    await drain(w)
    const live = call('get_page', { path: '/events' })
    expect(live.sections.map((section: { type: string }) => section.type)).toEqual([...before, 'ButtonGroup'])

    call('undo_change', { change_id: added.change.id, reason: 'The owner asked to take the buttons off.' })
    await drain(w)
    expect(call('get_page', { path: '/events' }).sections.map((section: { type: string }) => section.type)).toEqual(before)
  })
})

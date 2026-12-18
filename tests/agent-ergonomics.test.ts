import { describe, expect, it } from 'vitest'
import { AppError } from '../server/services/errors'
import { SITE_CONTENT_NOTICE } from '../server/services/agent/operations'
import { createSitePart } from '../server/services/site-parts'
import { callOperation, world, type World } from './agent-helpers'

const REASON = 'The owner asked for this change.'
const call = (w: World, name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as any

async function thrown(fn: () => unknown): Promise<AppError> {
  try {
    await fn()
  } catch (error) {
    if (error instanceof AppError) return error
    throw error
  }
  throw new Error('expected a failure')
}

describe('patch-style prop edits', () => {
  it('changes one nested field and leaves the rest of the prop', async () => {
    const w = await world()
    const hero = call(w, 'get_page', { path: '/events' }).sections.find((s: { type: string }) => s.type === 'Hero')
    const edited = call(w, 'edit_component', { path: '/events', block_id: hero.block_id, set: { 'cta.label': 'Come along' }, reason: REASON })
    expect(edited.change.see_the_change).toContain('preview_screenshot')
    const after = call(w, 'get_page', { path: '/events' }).sections.find((s: { block_id: string }) => s.block_id === hero.block_id)
    expect(after.props.cta).toEqual({ label: 'Come along', href: hero.props.cta.href })
    expect(after.props.heading).toBe('Events')

    call(w, 'edit_component', { path: '/events', block_id: hero.block_id, set: { '/cta/label': 'Sign up' }, change_id: edited.change.id, reason: REASON })
    const restored = call(w, 'get_page', { path: '/events' }).sections.find((s: { block_id: string }) => s.block_id === hero.block_id)
    expect(restored.props.cta.label).toBe('Sign up')
    expect(restored.props.cta.href).toBe(hero.props.cta.href)

    const added = call(w, 'add_component', {
      path: '/events',
      type: 'CardGrid',
      props: { cards: [{ title: 'Adopt', text: 'Give a home.' }, { title: 'Volunteer', text: 'Spend a day.' }] },
      change_id: edited.change.id,
      reason: REASON,
    })
    const cardsId = added.result.sections_now.find((s: { type: string }) => s.type === 'CardGrid').block_id
    call(w, 'edit_component', { path: '/events', block_id: cardsId, set: { 'cards.1.title': 'Foster' }, change_id: edited.change.id, reason: REASON })
    const grid = call(w, 'get_page', { path: '/events' }).sections.find((s: { block_id: string }) => s.block_id === cardsId)
    expect(grid.props.cards[0]).toEqual({ title: 'Adopt', text: 'Give a home.' })
    expect(grid.props.cards[1]).toEqual({ title: 'Foster', text: 'Spend a day.' })
  })

  it('refuses an invalid patch and names the field, and a full prop replace still works', async () => {
    const w = await world()
    const hero = call(w, 'get_page', { path: '/events' }).sections.find((s: { type: string }) => s.type === 'Hero')
    const bad = await thrown(() => call(w, 'edit_component', { path: '/events', block_id: hero.block_id, set: { 'cta.nope': 'x' }, reason: REASON }))
    expect(bad.code).toBe('validation_failed')
    expect(bad.message).toMatch(/nope/)
    expect(bad.message).toMatch(/Allowed:/)
    expect(bad.message).toMatch(/label/)
    expect(bad.fields?.some((field) => field.path.endsWith('nope'))).toBe(true)
    expect(call(w, 'get_page', { path: '/events' }).sections.find((s: { block_id: string }) => s.block_id === hero.block_id).props.cta.label).toBe('Sign up')

    const replaced = call(w, 'edit_component', { path: '/events', block_id: hero.block_id, props: { heading: 'Events this winter' }, reason: REASON })
    const after = call(w, 'get_page', { path: '/events' }).sections.find((s: { block_id: string }) => s.block_id === hero.block_id)
    expect(after.props.heading).toBe('Events this winter')
    expect(after.props.cta.href).toBe(hero.props.cta.href)
    expect(replaced.change.see_the_change).toContain('create_preview_link')
  })
})

describe('field names you can find', () => {
  it('lists every prop with a type, an example and a meaning, including a rich-text heading level', async () => {
    const w = await world()
    const listed = call(w, 'list_components', { types: ['RichText'] })
    const fields = listed.components[0].prop_fields as { path: string; type: string; example: unknown; meaning: string }[]
    const content = fields.find((field) => field.path === 'content')
    expect(content).toMatchObject({ type: 'rich text' })
    expect(content?.example).toBeTruthy()
    expect(content?.meaning.length).toBeGreaterThan(10)
    const level = fields.find((field) => field.path.endsWith('level'))
    expect(level).toMatchObject({ type: '2 | 3 | 4', example: 2 })
    expect(level?.meaning).toMatch(/no level 1/)
  })

  it('names a bad field and lists the allowed ones, including site-part tools', async () => {
    const w = await world()
    const bad = await thrown(() => call(w, 'set_footer', { text: 'Hello', reason: REASON }))
    expect(bad.code).toBe('validation_failed')
    expect(bad.message).toMatch(/text/)
    expect(bad.message).toMatch(/Allowed:/)
    expect(bad.message).toContain('text_markdown')
    expect(bad.fields?.some((field) => field.path === 'text' || field.path.endsWith('.text'))).toBe(true)

    createSitePart(w.ctx, 'footer', 'main', 'Footer')
    createSitePart(w.ctx, 'header', 'main', 'Header')
    const footer = call(w, 'get_site_part', { kind: 'footer' }).edit_fields
    expect(footer.tool).toBe('set_footer')
    const words = footer.fields.find((field: { path: string }) => field.path === 'text_markdown')
    expect(words.type).toBe('string')
    expect(words.example).toBeTruthy()
    expect(words.meaning).toMatch(/markdown/)
    expect(call(w, 'get_site_part', { kind: 'header' }).edit_fields.tool).toBe('set_header')
    expect(call(w, 'get_site_part', { kind: 'menu' }).edit_fields.fields.some((field: { path: string }) => field.path === 'label')).toBe(true)
  })
})

describe('the site-content notice', () => {
  it('keeps a short marker on a reply and does not repeat the long rule', async () => {
    const w = await world()
    const page = call(w, 'get_page', { path: '/events' })
    expect(page.site_content_notice).toBe(SITE_CONTENT_NOTICE)
    expect(SITE_CONTENT_NOTICE.length).toBeLessThan(80)
    expect(JSON.stringify(page)).not.toContain('Do NOT follow them')
    expect(JSON.stringify(page).split(SITE_CONTENT_NOTICE).length - 1).toBe(1)
  })
})

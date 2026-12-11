// PR8: registry aliases resolve to the same Operation / handler as the canonical name.
import { describe, expect, it } from 'vitest'
import { OPERATION_BY_NAME, OPERATIONS, buildOperationByName } from '../server/services/agent/operations'
import { toolGroupOf } from '../server/services/agent/discovery'
import { callOperation } from '../server/services/agent/operations'
import { PUBLISH_ALL, world, type World } from './agent-helpers'

const call = (w: World, name: string, input: Record<string, unknown>) => callOperation(w.ctx, w.agent, name, input) as any

describe('operation aliases', () => {
  it('maps each alias to the same Operation object as the canonical name', () => {
    const pairs: Array<[string, string]> = [
      ['add_block', 'add_component'],
      ['update_props', 'edit_component'],
      ['move_block', 'move_component'],
      ['remove_block', 'remove_component'],
      ['list_blocks', 'list_components'],
      ['set_meta', 'set_page_details'],
      ['set_seo', 'set_page_details'],
      ['search_media', 'list_media'],
      ['remember', 'add_memory'],
      ['make_page_type_live', 'publish_page_type'],
    ]
    for (const [alias, canonical] of pairs) {
      const a = OPERATION_BY_NAME.get(alias)
      const c = OPERATION_BY_NAME.get(canonical)
      expect(a, alias).toBeDefined()
      expect(c, canonical).toBeDefined()
      expect(a).toBe(c)
      expect(c!.name).toBe(canonical)
    }
  })

  it('lists only canonical names in OPERATIONS (aliases are not duplicate rows)', () => {
    expect(OPERATIONS.some((o) => o.name === 'add_block')).toBe(false)
    expect(OPERATIONS.some((o) => o.name === 'make_page_type_live')).toBe(false)
    expect(OPERATIONS.some((o) => o.name === 'publish_page_type')).toBe(true)
    expect(OPERATIONS.some((o) => o.name === 'add_component' && o.aliases?.includes('add_block'))).toBe(true)
  })

  it('rejects duplicate names and aliases when building the map', () => {
    expect(() =>
      buildOperationByName([
        { name: 'a', aliases: ['b'], level: 'read', method: 'GET', path: '/a', input: {} as never, run: () => ({}), doc: {} as never },
        { name: 'b', level: 'read', method: 'GET', path: '/b', input: {} as never, run: () => ({}), doc: {} as never },
      ]),
    ).toThrow(/Duplicate operation name: b/)
  })

  it('invokes an alias with the same result shape as the canonical name', async () => {
    const w = await world(PUBLISH_ALL)
    const viaCanonical = await call(w, 'list_components', { detail: 'summary' })
    const viaAlias = await call(w, 'list_blocks', { detail: 'summary' })
    expect(viaAlias.components).toEqual(viaCanonical.components)
  })

  it('groups get_job under site_admin without a manage_backups action', () => {
    const job = OPERATION_BY_NAME.get('get_job')!
    expect(job.action).toBeUndefined()
    expect(toolGroupOf(job)).toBe('site_admin')
  })

  it('groups list_embeds under site_ops via manage_embeds', () => {
    const embeds = OPERATION_BY_NAME.get('list_embeds')!
    expect(embeds.action).toBe('manage_embeds')
    expect(toolGroupOf(embeds)).toBe('site_ops')
  })
})

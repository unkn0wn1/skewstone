// PR8: registry aliases resolve to the same Operation / handler as the canonical name.
import { describe, expect, it } from 'vitest'
import { OPERATION_BY_NAME, OPERATIONS, buildOperationByName, invoke } from '../server/services/agent/operations'
import { guiPrincipal } from '../server/services/agent/principal'
import { toolGroupOf } from '../server/services/agent/discovery'
import { AppError } from '../server/services/errors'
import { PUBLISH_ALL, world, type World, callOperation } from './agent-helpers'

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

  it('routes an alias of a migrated operation through invokeDefined() and authorise()', async () => {
    const w = await world(PUBLISH_ALL)
    const canonical = OPERATION_BY_NAME.get('delete_media')!
    const alias = 'remove_media_alias_test'
    OPERATION_BY_NAME.set(alias, canonical)
    const input = { media_id: 'med_missing', reason: 'Bin the unused photo.' }
    try {
      // Publisher lacks media.delete: authorise() rejects with forbidden rather than falling through to the legacy stub.
      expect(() => invoke(w.ctx, guiPrincipal(w.publisher), alias, input)).toThrow(AppError)
      try {
        invoke(w.ctx, guiPrincipal(w.publisher), alias, input)
      } catch (error) {
        expect(error).toBeInstanceOf(AppError)
        expect((error as AppError).code).toBe('forbidden')
      }
      // Admin passes authorise() and executes the defined operation (throwing not_found, not the legacy internal stub error).
      try {
        invoke(w.ctx, guiPrincipal(w.admin), alias, input)
        expect.unreachable('expected not_found')
      } catch (error) {
        expect(error).toBeInstanceOf(AppError)
        expect((error as AppError).code).toBe('not_found')
      }
    } finally {
      OPERATION_BY_NAME.delete(alias)
    }
  })

  it('groups get_job under content so a publisher can follow a publish they started', () => {
    const job = OPERATION_BY_NAME.get('get_job')!
    expect(job.action).toBeUndefined()
    expect(toolGroupOf(job)).toBe('content')
  })

  it('groups list_embeds under site_ops via manage_embeds', () => {
    const embeds = OPERATION_BY_NAME.get('list_embeds')!
    expect(embeds.action).toBe('manage_embeds')
    expect(toolGroupOf(embeds)).toBe('site_ops')
  })
})

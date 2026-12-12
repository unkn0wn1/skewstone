// MCP nested inputs: snake_case in, camelCase out for services.
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { camelToSnakeKey, mapKeysDeep, mcpSnakeSchema, snakeToCamelKey } from '../shared/mcp-snake'
import { settingsPatchObject, stripRetiredSettings } from '../shared/settings'
import { agentRuleSchema } from '../shared/agent/rules'
import { templateRulesSchema } from '../shared/templates'
import { ADMIN_OPERATIONS } from '../server/services/agent/admin-operations'

describe('mcpSnakeSchema', () => {
  it('renames nested object keys in JSON Schema and maps parse output to camelCase', () => {
    const schema = mcpSnakeSchema(
      z
        .object({
          primaryDomain: z.string().optional(),
          tracking: z.object({ bannerText: z.string().optional() }).strict().optional(),
        })
        .strict(),
    )
    const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as {
      properties: Record<string, { properties?: Record<string, unknown> }>
    }
    expect(Object.keys(json.properties)).toEqual(['primary_domain', 'tracking'])
    expect(Object.keys(json.properties.tracking!.properties!)).toEqual(['banner_text'])
    expect(schema.parse({ primary_domain: 'example.org', tracking: { banner_text: 'Hi' } })).toEqual({
      primaryDomain: 'example.org',
      tracking: { bannerText: 'Hi' },
    })
  })

  it('settings / rules / template wrappers strip retired keys and accept snake_case', () => {
    const patch = z.preprocess(stripRetiredSettings, mcpSnakeSchema(settingsPatchObject))
    expect(patch.parse({ workflow: { selfApproval: true }, primary_domain: 'a.example.org', title_pattern: '{page}' })).toEqual({
      primaryDomain: 'a.example.org',
      titlePattern: '{page}',
    })

    const rule = mcpSnakeSchema(agentRuleSchema)
    expect(
      rule.parse({
        label: 'No legal',
        actions: ['edit_text'],
        targets: { page_paths: ['/legal/*'] },
        result: 'deny',
      }),
    ).toMatchObject({ targets: { pagePaths: ['/legal/*'] }, result: 'deny' })

    const rules = mcpSnakeSchema(templateRulesSchema)
    expect(rules.parse({ label: 'Event', allowed_blocks: ['Hero', 'RichText'] })).toMatchObject({
      schemaVersion: 1,
      allowedBlocks: ['Hero', 'RichText'],
    })
  })

  it('update_settings / update_token / define_page_type MCP inputs are fully snake_case in JSON Schema', () => {
    function assertProps(value: unknown, path: string, failures: string[]) {
      if (!value || typeof value !== 'object') return
      if (Array.isArray(value)) {
        for (const [i, item] of (value as unknown[]).entries()) assertProps(item, `${path}[${i}]`, failures)
        return
      }
      const obj = value as Record<string, unknown>
      if (obj.properties && typeof obj.properties === 'object') {
        for (const prop of Object.keys(obj.properties as object)) {
          if (!/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(prop)) failures.push(`${path}.properties.${prop}`)
          assertProps((obj.properties as Record<string, unknown>)[prop], `${path}.properties.${prop}`, failures)
        }
      }
      for (const [key, child] of Object.entries(obj)) {
        if (key === 'properties') continue
        assertProps(child, `${path}.${key}`, failures)
      }
    }

    const failures: string[] = []
    for (const name of ['update_settings', 'update_token', 'define_page_type'] as const) {
      const op = ADMIN_OPERATIONS.find((o) => o.name === name)!
      assertProps(z.toJSONSchema(op.input, { io: 'input', unrepresentable: 'any' }), name, failures)
    }
    expect(failures).toEqual([])
  })

  it('mapKeysDeep round-trips camel ↔ snake', () => {
    const camel = { primaryDomain: 'x', nested: { bannerText: 'y' } }
    expect(mapKeysDeep(camel, camelToSnakeKey)).toEqual({ primary_domain: 'x', nested: { banner_text: 'y' } })
    expect(mapKeysDeep(mapKeysDeep(camel, camelToSnakeKey), snakeToCamelKey)).toEqual(camel)
  })
})

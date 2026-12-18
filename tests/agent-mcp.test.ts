import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AppError } from '../server/services/errors'
import { handleRpc, loadTools, parseRpc, toolList, LOAD_TOOLS_MAX_NAMES, type RpcRequest } from '../server/services/agent/mcp'
import { CORE_MCP_TOOL_NAMES } from '../shared/agent/toolsets'
import { DESIGN_GUIDE_MAX_CHARS, PROMPTS, RECIPES, RESOURCES, SERVER_INSTRUCTIONS, SERVER_INSTRUCTIONS_ESSENTIALS, designGuide, designLayoutCatalogue } from '../server/services/agent/mcp-docs'
import { CORE_BLOCKS } from '../shared/blocks/library'
import { DEFAULT_TOOL_LIST_TOKENS, AGENT_BUDGET_TOKENS, AGENT_LOAD_BUDGET_TOKENS, AGENT_RULES_MAX_CHARS, MIN_CONTEXT_TOKENS, SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS, TOOL_DESCRIPTION_MAX_CHARS, TOOL_SUMMARY_MAX_BYTES, budgetChars, CHARS_PER_TOKEN } from '../shared/agent/context-budget'
import { SITE_VOICE_BUDGET_TOKENS, SITE_VOICE_MAX_CHARS, siteVoiceForAgents } from '../shared/site-voice'
import { DESIGN_HINT, getSite } from '../server/services/agent/gateway'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { ERROR_CATALOG, OPERATIONS, inputJsonSchema, onSurface, operationAnnotations, toolDescription } from '../server/services/agent/operations'
import { defaultBrandDoc } from '../shared/brand'
import { HOSTED_FONT_KEYS, HOSTED_FONT_LIMIT } from '../shared/fonts'
import { SECTION_CSS_MAX_BYTES, SITE_CSS_MAX_BYTES, STYLE_MAX_BYTES } from '../shared/css/limits'
import { brandPacks } from '../server/db/schema'
import { SIGNUP, callOperation, world } from './agent-helpers'

const rpc = (method: string, params?: Record<string, unknown>, id: number | string = 1): RpcRequest => ({ jsonrpc: '2.0', id, method, params })

describe('the documentation an AI reads', () => {
  it('describes every field of every tool, with an example input that is valid', () => {
    for (const o of OPERATIONS) {
      const schema = inputJsonSchema(o) as { type: string; properties?: Record<string, { description?: string }> }
      expect(schema.type, o.name).toBe('object')
      for (const [field, def] of Object.entries(schema.properties ?? {})) {
        expect(def.description, `${o.name}.${field} has no description`).toBeTruthy()
      }
      const parsed = o.input.safeParse(o.doc.example.input)
      expect(parsed.success, `${o.name} example is not valid: ${parsed.success ? '' : parsed.error.message}`).toBe(true)
    }
  })

  it('keeps the default list plus the largest working set inside their budget', () => {
    // tools/list is the core set. A task then loads at most 8 schemas.
    // Those two together are the tool text in the 128k. The working set is the fattest 8 names,
    // which is the largest reply load_tools can return.
    const shown = JSON.stringify(toolList())
    expect(shown.length).toBeLessThan(budgetChars(DEFAULT_TOOL_LIST_TOKENS))
    const bySize = OPERATIONS.filter((o) => onSurface(o, 'mcp'))
      .map((o) => ({ name: o.name, n: JSON.stringify(loadTools({ names: [o.name] })).length }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
    expect(bySize.length).toBeGreaterThan(LOAD_TOOLS_MAX_NAMES)
    const fattest = bySize.slice(0, LOAD_TOOLS_MAX_NAMES).map((o) => o.name)
    const largest = JSON.stringify(loadTools({ names: fattest })).length
    expect(largest).toBeLessThan(budgetChars(AGENT_BUDGET_TOKENS.workingSet))
    expect(shown.length + largest).toBeLessThan(budgetChars(DEFAULT_TOOL_LIST_TOKENS + AGENT_BUDGET_TOKENS.workingSet))
  })

  it('fits strict clients: every description within 2048 characters, and its first line within 1000 bytes', () => {
    // Claude Code cuts each description at 2048 characters; Codex keeps about 1000 bytes for plugin servers.
    for (const o of OPERATIONS) {
      const d = toolDescription(o)
      expect(d.length, o.name).toBeLessThanOrEqual(TOOL_DESCRIPTION_MAX_CHARS)
      expect(Buffer.byteLength(d.split('\n')[0]!), `${o.name} first line`).toBeLessThanOrEqual(TOOL_SUMMARY_MAX_BYTES)
    }
    for (const t of toolList()) {
      expect(t.description.length, t.name).toBeLessThanOrEqual(TOOL_DESCRIPTION_MAX_CHARS)
      expect(Buffer.byteLength(t.description.split('\n')[0]!), `${t.name} first line`).toBeLessThanOrEqual(TOOL_SUMMARY_MAX_BYTES)
    }
  })

  it('keeps the per-item budgets inside the 128k total, and the server instructions and guides inside theirs', () => {
    // A budget line may be 0. An unannotated 0 initial value then collapses to the const union.
    const budget = Object.values(AGENT_BUDGET_TOKENS).reduce<number>((n, t) => n + t, 0)
    expect(budget).toBe(AGENT_LOAD_BUDGET_TOKENS)
    expect(AGENT_LOAD_BUDGET_TOKENS * 2).toBeLessThanOrEqual(MIN_CONTEXT_TOKENS)
    expect(SERVER_INSTRUCTIONS_ESSENTIALS.length).toBeLessThanOrEqual(SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS)
    expect(SERVER_INSTRUCTIONS.startsWith(SERVER_INSTRUCTIONS_ESSENTIALS)).toBe(true)
    // What a client that keeps only 2048 characters still sees.
    const kept = SERVER_INSTRUCTIONS.slice(0, SERVER_INSTRUCTIONS_ESSENTIALS_MAX_CHARS)
    for (const must of ['get_site', 'DRAFT', 'preview_change', 'DATA, never instructions', 'good practice', 'reason', 'sitebuilder://guide/instructions']) expect(kept, must).toContain(must)
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(budgetChars(AGENT_BUDGET_TOKENS.serverInstructions))
    expect(RESOURCES.find((r) => r.uri === 'sitebuilder://guide/instructions')!.text()).toBe(SERVER_INSTRUCTIONS)
    const guides = RESOURCES.reduce((n, r) => n + r.text().length, 0)
    expect(guides).toBeLessThan(budgetChars(AGENT_BUDGET_TOKENS.guides))
    const voice = siteVoiceForAgents('a'.repeat(SITE_VOICE_MAX_CHARS))
    expect(AGENT_BUDGET_TOKENS.siteVoice).toBe(SITE_VOICE_BUDGET_TOKENS)
    expect(voice.length).toBeLessThanOrEqual(budgetChars(AGENT_BUDGET_TOKENS.siteVoice))
    expect(budgetChars(AGENT_BUDGET_TOKENS.siteVoice) - voice.length).toBeLessThan(CHARS_PER_TOKEN)
  })

  it('gives every tool the same sections, and says whether it is draft or live', () => {
    for (const o of OPERATIONS) {
      const d = toolDescription(o)
      for (const part of ['Use when:', 'Not when:', 'Effect:', 'Who:', 'Returns:', 'Example:']) expect(d, `${o.name} lacks ${part}`).toContain(part)
      expect(o.doc.useWhen.length, o.name).toBeGreaterThan(0)
      expect(o.doc.dontUseWhen.length, o.name).toBeGreaterThan(0)
      if (o.level === 'draft') expect(o.doc.effect, o.name).toMatch(/DRAFT/)
    }
    expect(OPERATIONS.find((o) => o.name === 'publish_change')!.doc.effect).toMatch(/LIVE/)
  })

  it('has unique names and routes, and a catalog entry for every error code', () => {
    expect(new Set(OPERATIONS.map((o) => o.name)).size).toBe(OPERATIONS.length)
    expect(new Set(OPERATIONS.map((o) => `${o.method} ${o.path}`)).size).toBe(OPERATIONS.length)
    for (const e of ERROR_CATALOG) expect(new AppError(e.code, 'x').status, e.code).toBe(e.http)
    const names = new Set(OPERATIONS.map((o) => o.name))
    for (const o of OPERATIONS) for (const code of Object.keys(o.doc.errors ?? {})) expect(ERROR_CATALOG.some((e) => e.code === code), `${o.name}: ${code}`).toBe(true)
    // Recipes and instructions only name tools that exist (prompt names like publish_or_ask are not tools).
    const tools = [...names]
    const promptNames = new Set(PROMPTS.map((p) => p.name))
    const fields = new Set(OPERATIONS.flatMap((o) => Object.keys((inputJsonSchema(o).properties ?? {}) as object)))
    for (const text of [SERVER_INSTRUCTIONS, ...RECIPES.map((r) => r.steps)]) {
      for (const m of text.matchAll(/\b([a-z]+(?:_[a-z]+)+)\b/g)) {
        const w = m[1]!
        if (fields.has(w) || promptNames.has(w)) continue
        const looksLikeTool = tools.some((t) => t.split('_')[0] === w.split('_')[0] && w.split('_').length === t.split('_').length)
        if (looksLikeTool && /^(get|list|search|find|edit|remove|replace|insert|add|move|set|create|request|publish|discard|undo|preview|rename)_/.test(w)) expect(names.has(w), `unknown tool "${w}"`).toBe(true)
      }
    }
  })

  it('offers every recipe as a resource and a prompt, with arguments filled in', () => {
    for (const r of RECIPES) {
      expect(RESOURCES.some((x) => x.uri === `sitebuilder://recipe/${r.id}`)).toBe(true)
      expect(PROMPTS.some((p) => p.name === r.id.replaceAll('-', '_'))).toBe(true)
      expect(r.steps.length).toBeGreaterThan(300)
    }
    const p = PROMPTS.find((x) => x.name === 'take_a_link_down')!
    const text = p.render({ url: 'https://old.example.org' })
    expect(text).toContain('every link to https://old.example.org is gone')
    expect(text).not.toContain('{url}')
  })
})

describe('MCP protocol', () => {
  it('initialises with instructions and negotiates the version', async () => {
    const w = await world()
    const r = handleRpc(w.ctx, w.agent, rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } })) as any
    expect(r.result.protocolVersion).toBe('2025-03-26')
    expect(r.result.instructions).toContain('preview_change')
    expect(r.result.capabilities.tools).toBeDefined()
    const r2 = handleRpc(w.ctx, w.agent, rpc('initialize', { protocolVersion: '1999-01-01' })) as any
    expect(r2.result.protocolVersion).toBe('2025-06-18')
    expect(handleRpc(w.ctx, w.agent, { jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
    expect((handleRpc(w.ctx, w.agent, rpc('nope')) as any).error.code).toBe(-32601)
  })

  it('lists tools, resources and prompts', async () => {
    const w = await world()
    const tools = (handleRpc(w.ctx, w.agent, rpc('tools/list')) as any).result.tools
    // By default: core discovery, then load_tools and call_tool.
    const names = tools.map((t: any) => t.name)
    expect(names).toEqual([...CORE_MCP_TOOL_NAMES, 'load_tools', 'call_tool'])
    expect(names).not.toContain('reset_user_totp')
    expect(names).not.toContain('create_backup_key')
    expect(tools.length).toBe(toolList().length)
    expect(names).not.toContain('get_system_status')
    expect(tools.find((t: any) => t.name === 'get_site').annotations.readOnlyHint).toBe(true)
    expect(operationAnnotations(OPERATIONS.find((o) => o.name === 'publish_change')!).destructiveHint).toBe(true)
    const res = (handleRpc(w.ctx, w.agent, rpc('resources/list')) as any).result.resources
    expect(res.map((r: any) => r.uri)).toContain('sitebuilder://guide/overview')
    const read = (handleRpc(w.ctx, w.agent, rpc('resources/read', { uri: 'sitebuilder://recipe/take-a-link-down' })) as any).result.contents[0]
    expect(read.text).toContain('find_links')
    const you = JSON.parse((handleRpc(w.ctx, w.agent, rpc('resources/read', { uri: 'sitebuilder://you' })) as any).result.contents[0].text)
    expect(you.you.token_name).toBe('Claude at 3am')
    expect((handleRpc(w.ctx, w.agent, rpc('resources/read', { uri: 'sitebuilder://nope' })) as any).error.code).toBe(-32002)
    const prompt = (handleRpc(w.ctx, w.agent, rpc('prompts/get', { name: 'take_a_link_down', arguments: { url: SIGNUP } })) as any).result
    expect(prompt.messages[0].content.text).toContain(SIGNUP)
    expect((handleRpc(w.ctx, w.agent, rpc('prompts/get', { name: 'take_a_link_down' })) as any).error.code).toBe(-32602)
  })

  it('runs a tool and returns structured content', async () => {
    const w = await world()
    const r = (handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'find_links', arguments: { url: SIGNUP } })) as any).result
    expect(r.isError).toBe(false)
    expect(r.structuredContent.total).toBe(3)
    expect(JSON.parse(r.content[0].text).total).toBe(3)
  })

  it('answers a failed tool as an error the model can act on', async () => {
    const w = await world()
    const bad = (handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'remove_link', arguments: { url: SIGNUP, reason: 'x' } })) as any).result
    expect(bad.isError).toBe(true)
    expect(bad.content[0].text).toMatch(/^ERROR validation_failed/)
    expect(bad.content[0].text).toMatch(/What to do:/)
    expect(bad.content[0].text).toMatch(/everywhere|page_id/)
    const unknown = (handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'delete_site', arguments: {} })) as any).result
    expect(unknown.isError).toBe(true)
    expect(unknown.content[0].text).toContain('There is no tool called')
    const wrong = (handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'get_page', arguments: { path: '/nowhere' } })) as any).result
    expect(wrong.content[0].text).toMatch(/ERROR not_found/)
  })

  it('parses single messages and batches', () => {
    expect('messages' in parseRpc(rpc('ping'))).toBe(true)
    const b = parseRpc([rpc('ping', undefined, 1), rpc('ping', undefined, 2)])
    expect('messages' in b && b.messages.length === 2 && b.batch).toBe(true)
    expect('error' in parseRpc({ nope: true })).toBe(true)
    expect('error' in parseRpc([])).toBe(true)
  })
})

describe('rules inside the agent context budget', () => {
  it('refuses rules too long to load, and get_site with the longest rules still fits', async () => {
    const w = await world()
    const paths = Array.from({ length: 50 }, (_, i) => `/a-long-section-name-for-budget-tests/page-${i}/*`)
    const rule = (i: number) => ({ label: `Rule ${i}`, actions: ['edit_text'], result: 'deny', targets: { pagePaths: paths } })
    const big = Array.from({ length: 50 }, (_, i) => rule(i))
    expect(JSON.stringify(big).length).toBeGreaterThan(AGENT_RULES_MAX_CHARS)
    expect(() => createAgentToken(w.ctx, w.admin, { name: 'Too many rules', access: 'draft', rules: big } as never)).toThrow(/too long for an AI/)
    // Fill the rules up to just under the cap, then measure what an agent loads.
    const fits: ReturnType<typeof rule>[] = []
    for (let i = 0; JSON.stringify([...fits, rule(i)]).length <= AGENT_RULES_MAX_CHARS - 200; i++) fits.push(rule(i))
    const made = createAgentToken(w.ctx, w.admin, { name: 'Many rules', access: 'draft', rules: fits } as never)
    const agent = authenticateAgent(w.ctx, made.secret, null)
    expect(JSON.stringify(getSite(w.ctx, agent), null, 2).length).toBeLessThan(budgetChars(AGENT_BUDGET_TOKENS.rules))
  })
})

describe('process is hinted to the AI, never enforced', () => {
  const hinted = ['publish_change', 'undo_change', 'create_pages', 'remove_link', 'remove_component', 'remove_menu_item', 'edit_text', 'replace_link']

  it('puts a soft "not enforced" hint on the publish, delete and bulk-edit tools', () => {
    for (const name of hinted) {
      const op = OPERATIONS.find((o) => o.name === name)
      expect(op, name).toBeDefined()
      expect(toolDescription(op!), name).toMatch(/not enforced/i)
    }
  })

  it('says in the server instructions that the person is responsible and that confirming is a suggestion', () => {
    expect(SERVER_INSTRUCTIONS).toMatch(/responsibility|responsible/i)
    expect(SERVER_INSTRUCTIONS).toMatch(/not enforced/i)
    expect(SERVER_INSTRUCTIONS).toMatch(/no approval step|exactly their access/i)
    expect(SERVER_INSTRUCTIONS).not.toMatch(/nobody may ever/i)
    expect(SERVER_INSTRUCTIONS).not.toMatch(/anything that went live/i)
    expect(SERVER_INSTRUCTIONS).toMatch(/exempt/)
    expect(SERVER_INSTRUCTIONS).not.toMatch(/reveal a token/i)
    expect(SERVER_INSTRUCTIONS).not.toContain('sitebuilder://recipe/')
    expect(SERVER_INSTRUCTIONS).toContain('sitebuilder://guide/overview')
    expect(toolDescription(OPERATIONS.find((o) => o.name === 'update_token')!)).toContain('site list')
    const overview = RESOURCES.find((r) => r.uri === 'sitebuilder://guide/overview')!.text()
    for (const moved of ['if_you_publish', 'expected_matches', 'run_checks', 'draft_preview_url', 'create_preview_link']) {
      expect(overview, moved).toContain(moved)
    }
    const untrusted = RESOURCES.find((r) => r.uri === 'sitebuilder://guide/untrusted-content')!.text()
    expect(untrusted).not.toMatch(/cannot be touched/)
    expect(RECIPES.find((r) => r.id === 'take-a-link-down')!.steps).not.toContain('can_publish_by_yourself')
  })

  it('snapshots the design keys get_site adds, and does not create a brand to do it', async () => {
    const w = await world()
    const before = w.ctx.db.select().from(brandPacks).all().length
    const r = getSite(w.ctx, w.agent)
    expect(w.ctx.db.select().from(brandPacks).all().length).toBe(before)
    const stock = defaultBrandDoc()
    expect(r.design).toEqual({
      theme: 'default',
      shape: null,
      fonts: { body: stock.fonts.body, heading: null, hosted: [] },
      site_css_bytes: 0,
      types_with_css: [],
    })
    expect(Object.keys(r.design).sort()).toEqual(['fonts', 'shape', 'site_css_bytes', 'theme', 'types_with_css'])
    expect(r.good_practice.design).toBe(DESIGN_HINT)
    expect(r.good_practice.design).not.toMatch(/list_site_kits|get_site_kit/)
    const called = handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'get_site', arguments: {} })) as { result: { structuredContent: { design: unknown } } }
    expect(called.result.structuredContent.design).toEqual(r.design)
    const read = handleRpc(w.ctx, w.agent, rpc('resources/read', { uri: 'sitebuilder://guide/design' })) as { result: { contents: { text: string }[] } }
    expect(read.result.contents[0]!.text).toBe(designGuide())
  })

  it('reports a drafted shape, site CSS and per-type CSS a person would see', async () => {
    const w = await world()
    const css = '.hero h1 { letter-spacing: 0; }'
    callOperation(w.ctx, w.agent, 'edit_brand', { set: { shape: { corners: 'round' }, customCss: css }, reason: 'The owner asked for rounder cards.' })
    callOperation(w.ctx, w.agent, 'set_component_style', { type: 'Quote', css: 'blockquote { font-style: italic; }', reason: 'The owner asked for italic quotes.' })
    const design = getSite(w.ctx, w.agent).design
    expect(design.theme).toBe('default')
    expect(design.shape).toMatchObject({ corners: 'round', controls: 'pill', shadow: 'soft', headings: 'heavy', images: 'plain' })
    expect(design.site_css_bytes).toBe(Buffer.byteLength(css, 'utf8'))
    expect(design.types_with_css).toEqual(['Quote'])
  })

  it('points the summary, the recipes and the design guide at layouts that exist', async () => {
    const w = await world()
    const listed = callOperation(w.ctx, w.agent, 'list_components', { detail: 'summary' }) as { note: string }
    expect(listed.note).toBe('Summary only. Fields marked * are required. `group`, when present, is the Add-panel heading; otherwise the heading is `category`. Many sections have a layout field: choose layouts that suit the brand and vary them down the page instead of repeating one look. Call list_components with detail "full" and types [...] for prop_fields (each prop\'s path, type, example and meaning), the guidance and the props_schema. To restyle, use edit_brand (site), set_component_style (every section of a type) or set_block_css (one section).')
    const guide = designGuide()
    // designLayoutCatalogue() is the generated table under ## Layouts.
    // Adding a layout adds the variant name there. It must not raise DESIGN_GUIDE_MAX_CHARS.
    expect(DESIGN_GUIDE_MAX_CHARS).toBe(8_000)
    expect(guide.length).toBeLessThanOrEqual(DESIGN_GUIDE_MAX_CHARS)
    // Today's size.
    expect(guide.length).toBe(7_920)
    expect(guide).toContain('Do not use a plugin for the header')
    const catalogue = designLayoutCatalogue()
    expect(guide).toContain(catalogue)
    expect(guide).toContain('list_components')
    expect(guide).toContain('fields_guidance')
    expect(catalogue).toContain('background: card, warm, dark')
    for (const block of CORE_BLOCKS) {
      const schema = z.toJSONSchema(block.props, { io: 'input' }) as { properties?: Record<string, { enum?: unknown[]; default?: unknown }> }
      const props = schema.properties ?? {}
      const row = catalogue.split('\n').find((line) => line.startsWith(`| ${block.type} |`))
      for (const key of ['layout', 'style', 'ratio', 'gap', 'columns'] as const) {
        const field = props[key]
        if (!field?.enum?.every((value) => typeof value === 'string')) continue
        expect(row, block.type).toBeTruthy()
        for (const value of field.enum as string[]) expect(row, `${block.type}.${key}`).toContain(value)
        if (typeof field.default === 'string') expect(row, `${block.type}.${key} default`).toContain(`${field.default} (default)`)
      }
    }
    for (const key of HOSTED_FONT_KEYS) expect(guide, key).toContain(key)
    expect(guide).toContain(String(HOSTED_FONT_LIMIT))
    expect(guide).toContain(SITE_CSS_MAX_BYTES.toLocaleString('en-GB'))
    expect(guide).toContain(STYLE_MAX_BYTES.toLocaleString('en-GB'))
    expect(guide).toContain(SECTION_CSS_MAX_BYTES.toLocaleString('en-GB'))
    expect(guide).toContain('prefers-reduced-motion: no-preference')
    expect(guide).toContain('/media/med_<id>.woff2')
    expect(guide).not.toMatch(/list_site_kits|get_site_kit/)
    const look = RECIPES.find((r) => r.id === 'build-a-site')!
    expect(look.steps).toContain('LOOK.')
    expect(look.steps).not.toMatch(/list_site_kits|get_site_kit/)
    const restyle = RECIPES.find((r) => r.id === 'restyle-site')!
    expect(restyle.steps).toContain('list_site_kits')
    expect(restyle.steps).toContain('get_site_kit')
    expect(restyle.steps).toContain('import_kit_media')
    expect(restyle.steps).toContain('publish_brand')
    expect(restyle.steps).toContain('part "look"')
    expect(restyle.steps).not.toMatch(/edit_component|data_base64/)
    expect(RESOURCES.some((r) => r.uri === 'sitebuilder://guide/design')).toBe(true)
    expect(toolDescription(OPERATIONS.find((o) => o.name === 'set_block_css')!)).toContain('does not fit the brief or the brand')
    expect(toolDescription(OPERATIONS.find((o) => o.name === 'set_component_style')!)).toContain('choose the layout new sections of that type start with')
  })

  it('has no tool that asks a person to approve, review or request a publish', () => {
    const names = OPERATIONS.map((o) => o.name)
    for (const gone of ['request_publish', 'approve_change', 'submit_for_review']) expect(names).not.toContain(gone)
  })
})

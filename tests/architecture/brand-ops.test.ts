// edit_brand merges set/unset. replace_brand saves a whole document. Both undo the draft the same way.
import { describe, expect, it } from 'vitest'
import { defaultBrandDoc, type BrandDoc } from '../../shared/brand'
import { OPERATION_BY_NAME, agentPrincipal, guiPrincipal, inputJsonSchema, invoke } from '../../server/services/agent/operations'
import { loadTools } from '../../server/services/agent/mcp'
import { AppError } from '../../server/services/errors'
import { getBrand } from '../../server/services/brand'
import { editBrand } from '../../server/services/ops/brand/edit_brand'
import { replaceBrand } from '../../server/services/ops/brand/replace_brand'
import { authorise } from '../../server/services/policy/authorise'
import { world, type World } from '../agent-helpers'

const REASON = 'The owner asked for this.'

type Saved = { revision: number; doc: BrandDoc; next_steps?: string; site_content_notice?: string }

function strip(value: Saved): Omit<Saved, 'site_content_notice'> {
  const { site_content_notice: _notice, ...rest } = value
  return rest
}

async function failure(fn: () => unknown): Promise<AppError> {
  try {
    await fn()
    expect.unreachable()
  } catch (error) {
    expect(error).toBeInstanceOf(AppError)
    return error as AppError
  }
  throw new Error('unreachable')
}

function current(w: World) {
  return getBrand(w.ctx)
}

function replaceBody(revision: number, doc: unknown) {
  return { base_revision: revision, doc, reason: REASON }
}

describe('replace_brand and edit_brand', () => {
  it('refuses a publisher before the write, and lets an editor replace the draft', async () => {
    const w = await world()
    const before = current(w)
    const refused = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'replace_brand', replaceBody(before.revision, { ...before.doc, customCss: 'a { color: red; }' })))
    expect(refused.code).toBe('forbidden')
    expect(refused.message).toMatch(/brand and design/)
    expect(current(w).revision).toBe(before.revision)

    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'replace_brand', replaceBody(before.revision, { ...before.doc, customCss: 'a { color: blue; }' }))) as Saved
    expect(saved.site_content_notice).toBeUndefined()
    expect(saved.revision).toBe(before.revision + 1)
    expect(saved.doc.customCss).toBe('a { color: blue; }')
  })

  it('gives MCP, REST and the GUI the same replaced draft', async () => {
    async function save(via: 'mcp' | 'rest' | 'gui') {
      const w = await world()
      const before = current(w)
      const body = replaceBody(before.revision, { ...before.doc, customCss: 'a { color: green; }' })
      const principal = via === 'gui' ? guiPrincipal(w.editor) : agentPrincipal(w.agent, via)
      const saved = (await invoke(w.ctx, principal, 'replace_brand', body)) as Saved
      return { saved, stored: current(w).doc }
    }
    const mcp = await save('mcp')
    const rest = await save('rest')
    const gui = await save('gui')
    expect(strip(mcp.saved)).toEqual(strip(rest.saved))
    expect(strip(rest.saved)).toEqual(strip(gui.saved))
    expect(mcp.saved.site_content_notice).toBeTruthy()
    expect(rest.saved.site_content_notice).toBeTruthy()
    expect(gui.saved.site_content_notice).toBeUndefined()
    expect(mcp.stored).toEqual(rest.stored)
    expect(rest.stored).toEqual(gui.stored)
  })

  it('refuses camelCase and a missing reason, and leaves the draft', async () => {
    const w = await world()
    const before = current(w)
    const doc = { ...before.doc, customCss: 'a { color: red; }' }
    const camel = await failure(() => invoke(w.ctx, guiPrincipal(w.editor), 'replace_brand', { baseRevision: before.revision, doc, reason: REASON }))
    const missing = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'replace_brand', { base_revision: before.revision, doc }))
    expect(camel.code).toBe('validation_failed')
    expect(camel.status).toBe(400)
    expect(missing.code).toBe('validation_failed')
    expect(missing.message).toMatch(/^The input to replace_brand is not valid: reason: /)
    expect(current(w).revision).toBe(before.revision)
    expect(current(w).doc.customCss).toBe(before.doc.customCss)
  })

  it('conflicts when the base is ahead or another actor saved, and returns the current draft', async () => {
    const w = await world()
    const before = current(w)
    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'replace_brand', replaceBody(before.revision, { ...before.doc, customCss: 'a { color: blue; }' }))) as Saved
    const ahead = await failure(() => invoke(w.ctx, guiPrincipal(w.editor), 'replace_brand', replaceBody(saved.revision + 3, { ...before.doc, customCss: 'a { color: red; }' })))
    expect(ahead.code).toBe('conflict')
    expect(ahead.message).toMatch(/newer than the server/)
    expect(ahead.extra).toMatchObject({ current: { revision: saved.revision, doc: { customCss: 'a { color: blue; }' } } })

    const other = await failure(() => invoke(w.ctx, guiPrincipal(w.editor2), 'replace_brand', replaceBody(before.revision, { ...before.doc, customCss: 'a { color: red; }' })))
    expect(other.code).toBe('conflict')
    expect(other.message).toMatch(/Someone else changed this/)
    expect(other.extra).toMatchObject({ current: { revision: saved.revision, doc: { customCss: 'a { color: blue; }' } } })
    expect(current(w).revision).toBe(saved.revision)

    const sameActor = (await invoke(w.ctx, guiPrincipal(w.editor), 'replace_brand', replaceBody(before.revision, { ...before.doc, customCss: 'a { color: green; }' }))) as Saved
    expect(sameActor.revision).toBe(saved.revision + 1)
    expect(sameActor.doc.customCss).toBe('a { color: green; }')
  })

  it('undo of either op restores the previous draft', async () => {
    const w = await world()
    const before = current(w)
    const body = replaceBody(before.revision, { ...before.doc, customCss: 'a.replace-brief { color: red; }' })
    await invoke(w.ctx, guiPrincipal(w.editor), 'replace_brand', body)
    expect(current(w).doc.customCss).toContain('replace-brief')
    const principal = guiPrincipal(w.editor)
    const input = replaceBrand.input.parse(body)
    authorise(principal, replaceBrand, input)
    const restored = replaceBrand.undo(w.ctx, principal, input)
    expect(restored.doc).toEqual(before.doc)
    expect(current(w).doc.customCss ?? '').not.toContain('replace-brief')

    const edited = (await invoke(w.ctx, guiPrincipal(w.editor), 'edit_brand', { set: { customCss: 'a.edit-brief { color: blue; }' }, reason: REASON })) as Saved
    expect(edited.doc.customCss).toContain('edit-brief')
    const editInput = editBrand.input.parse({ set: { customCss: 'a.edit-brief { color: blue; }' }, reason: REASON })
    authorise(principal, editBrand, editInput)
    const back = editBrand.undo(w.ctx, principal, editInput)
    expect(back.doc).toEqual(before.doc)
    expect(current(w).doc).toEqual(before.doc)
  })

  it('merges set and unset for a session and for a token', async () => {
    const w = await world()
    const before = current(w)
    const session = (await invoke(w.ctx, guiPrincipal(w.editor), 'edit_brand', { set: { customCss: 'a { color: navy; }' }, reason: REASON })) as Saved
    expect(session.site_content_notice).toBeUndefined()
    expect(session.next_steps).toMatch(/publish_brand/)
    expect(session.revision).toBe(before.revision + 1)
    expect(current(w).doc.customCss).toBe('a { color: navy; }')

    const token = (await invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'edit_brand', { unset: ['customCss'], reason: REASON })) as Saved
    expect(token.site_content_notice).toBeTruthy()
    expect(token.next_steps).toMatch(/publish_brand/)
    expect(token.doc.customCss).toBeUndefined()
    expect(current(w).doc.customCss).toBeUndefined()

    const again = (await invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'edit_brand', { set: { customCss: 'a { color: teal; }' }, reason: REASON })) as Saved
    expect(again.doc.customCss).toBe('a { color: teal; }')
    const cleared = (await invoke(w.ctx, guiPrincipal(w.editor), 'edit_brand', { unset: ['customCss'], reason: REASON })) as Saved
    expect(cleared.doc.customCss).toBeUndefined()
    expect(current(w).doc.customCss).toBeUndefined()
  })

  it('advertises one snake_case schema, with draft undo, on MCP', async () => {
    for (const op of [editBrand, replaceBrand]) {
      const listed = OPERATION_BY_NAME.get(op.name)!
      expect(listed.input).toBe(op.input)
      expect(listed.guiInput).toBeUndefined()
      expect(listed.allowGui).toBe(true)
      expect(listed.undo).toEqual({ kind: 'draft' })
      expect(op.reversibility).toEqual({ kind: 'undo', undo: 'draft' })
      expect(op.input.safeParse(listed.doc.example.input).success).toBe(true)
      expect(loadTools({ names: [op.name] }).tools[0]?.inputSchema).toEqual(inputJsonSchema(listed))
    }
    const w = await world()
    const names = (invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'list_ops', {}) as { ops: { name: string }[] }).ops.map((op) => op.name)
    expect(names).toContain('replace_brand')
    expect(names).toContain('edit_brand')
  })
})

// ADR 0030: preview-link ops via invoke for token principals; role denial matches session.
import { afterEach, describe, expect, it } from 'vitest'
import { agentPrincipal, guiPrincipal, invoke } from '../server/services/agent/operations'
import { applyPageOps, createPage } from '../server/services/pages'
import { updateSettings } from '../server/services/settings'
import { resolvePreviewLink } from '../server/services/preview-links'
import { createAgentToken, authenticateAgent } from '../server/services/agent/tokens'
import { addToken, code, world } from './agent-helpers'

const ORIGIN = 'https://preview.example.org'
const secretOf = (url: string) => url.slice(`${ORIGIN}/s/`.length)

afterEach(() => {
  delete process.env.SITEBUILDER_PREVIEW_ORIGIN
  delete process.env.SITEBUILDER_PREVIEW_LINKS
})

async function ready() {
  process.env.SITEBUILDER_PREVIEW_ORIGIN = ORIGIN
  delete process.env.SITEBUILDER_PREVIEW_LINKS
  const w = await world()
  updateSettings(w.ctx, w.admin, { previewLinks: { enabled: true } })
  const { page } = createPage(w.ctx, w.editor, { title: 'Token share', template: 'standard' })
  applyPageOps(w.ctx, w.editor, page.id, 0, [{ op: 'add_block', block: { type: 'Quote', props: { text: 'Embargoed for trustees' } } }])
  const made = createAgentToken(w.ctx, w.admin, { name: 'Editor share', access: 'draft', ownerUserId: w.editor.id })
  const editorAgent = authenticateAgent(w.ctx, made.secret, null)
  return { w, pageId: page.id, editorAgent }
}

describe('preview links via token invoke', () => {
  it('editor token creates, lists, revokes; the URL resolves the pinned draft', async () => {
    const { w, pageId, editorAgent } = await ready()
    const principal = agentPrincipal(editorAgent, 'mcp')

    const status = invoke(w.ctx, principal, 'preview_links_status', {}) as { enabled: boolean; configured: boolean }
    expect(status.enabled).toBe(true)
    expect(status.configured).toBe(true)

    const created = invoke(w.ctx, principal, 'create_preview_link', {
      subject_type: 'page',
      subject_id: pageId,
      days: 7,
      label: 'Trustees',
    }) as { link: { id: string; state: string }; url: string }
    expect(created.link.state).toBe('active')
    expect(created.url).toMatch(new RegExp(`^${ORIGIN}/s/[A-Za-z0-9_-]{43}$`))

    const listed = invoke(w.ctx, principal, 'list_preview_links', {
      subject_type: 'page',
      subject_id: pageId,
    }) as { links: { id: string }[] }
    expect(listed.links.map((l) => l.id)).toContain(created.link.id)
    expect(JSON.stringify(listed)).not.toContain(secretOf(created.url))

    const resolved = resolvePreviewLink(w.ctx, secretOf(created.url))
    expect(resolved.ok).toBe(true)
    if (resolved.ok) expect(resolved.link.id).toBe(created.link.id)

    const revoked = invoke(w.ctx, principal, 'revoke_preview_link', { link_id: created.link.id }) as {
      link: { state: string }
    }
    expect(revoked.link.state).toBe('revoked')
    expect(resolvePreviewLink(w.ctx, secretOf(created.url))).toEqual({ ok: false, state: 'revoked' })
  })

  it('denies a publisher token on an agent change the same way a publisher session is denied', async () => {
    const { w, pageId } = await ready()
    // Open change owned via admin token edit, then try share as publisher.
    const change = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'add_component', {
      page_id: pageId,
      type: 'Quote',
      props: { text: 'Extra' },
      reason: 'Need an open change for the denial case.',
    }) as { change: { id: string } }

    const pubTok = addToken(w, { name: 'Publisher share', access: 'draft', ownerUserId: w.publisher.id })
    const asToken = () =>
      invoke(w.ctx, agentPrincipal(pubTok.agent, 'mcp'), 'create_preview_link', {
        subject_type: 'change',
        subject_id: change.change.id,
      })
    const asSession = () =>
      invoke(w.ctx, guiPrincipal(w.publisher), 'create_preview_link', {
        subjectType: 'change',
        subjectId: change.change.id,
      })
    expect(await code(asToken)).toBe('forbidden')
    expect(await code(asSession)).toBe('forbidden')
  })
})

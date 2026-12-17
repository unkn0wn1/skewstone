import { describe, expect, it } from 'vitest'
import { runJobsOnce } from '../../server/services/jobs'
import { applyPageOps, createPage } from '../../server/services/pages'
import { publishPage } from '../../server/services/publish-now'
import { createSitePart } from '../../server/services/site-parts'
import { authenticateAgent, createAgentToken } from '../../server/services/agent/tokens'
import { IMG, setup } from '../helpers'
import { callOperation, code, handlers } from '../agent-helpers'

const REASON = 'The owner asked to use the Atelier look.'

describe('apply_kit_look', () => {
  it('copies the look onto drafts and leaves the published page alone', async () => {
    const s = setup()
    const made = createAgentToken(s.ctx, s.admin, { name: 'Look', access: 'draft', rules: [] })
    const agent = authenticateAgent(s.ctx, made.secret, null)
    createSitePart(s.ctx, 'header', 'header', 'Header', s.admin)
    createSitePart(s.ctx, 'footer', 'footer', 'Footer', s.admin)
    createSitePart(s.ctx, 'menu', 'main', 'Main menu', s.admin)
    const { page } = createPage(s.ctx, s.editor, { title: 'Home', template: 'standard', slug: '' })
    applyPageOps(s.ctx, s.editor, page.id, 0, [{ op: 'add_block', block: { type: 'Hero', props: { heading: 'Keep me', image: IMG } } }])
    publishPage(s.ctx, s.admin2, page.id)
    await runJobsOnce(s.ctx, handlers)

    const applied = (await callOperation(s.ctx, agent, 'apply_kit_look', { kit: 'atelier', reason: REASON })) as { change: { title: string; status: string } }
    expect(applied.change.status).toBe('open')
    expect(applied.change.title).toBe('Apply the Atelier look')

    const brand = (await callOperation(s.ctx, agent, 'get_brand', {})) as { doc: { menuStyle: string; fonts: { heading: string }; shape: { corners: string } }; has_unpublished_changes: boolean }
    expect(brand.has_unpublished_changes).toBe(true)
    expect(brand.doc.menuStyle).toBe('hamburger')
    expect(brand.doc.fonts.heading).toContain('Fraunces')
    expect(brand.doc.shape.corners).toBe('none')

    const header = (await callOperation(s.ctx, agent, 'get_site_part', { kind: 'header' })) as { document: { style: string } }
    expect(header.document.style).toBe('hamburger')
    const footer = (await callOperation(s.ctx, agent, 'get_site_part', { kind: 'footer' })) as { document: { layout: string } }
    expect(footer.document.layout).toBe('simple')

    const listed = (await callOperation(s.ctx, agent, 'list_components', { detail: 'summary', types: ['Hero', 'CardGrid', 'Gallery'] })) as { components: { type: string; site_defaults?: { layout?: string } }[] }
    const layout = (type: string) => listed.components.find((item) => item.type === type)?.site_defaults?.layout
    expect(layout('Hero')).toBe('text')
    expect(layout('CardGrid')).toBe('overlay')
    expect(layout('Gallery')).toBe('columns')

    const home = (await callOperation(s.ctx, agent, 'get_page', { page_id: page.id })) as { page: { has_unpublished_changes: boolean }; sections: { props: { heading?: string } }[] }
    expect(home.page.has_unpublished_changes).toBe(false)
    expect(home.sections[0]?.props.heading).toBe('Keep me')

    expect(await code(() => callOperation(s.ctx, agent, 'apply_kit_look', { kit: 'nope', reason: REASON }))).toBe('not_found')
  })

  it('writes nothing when the footer is refused', async () => {
    const s = setup()
    const made = createAgentToken(s.ctx, s.admin, { name: 'Look', access: 'draft', rules: [{ label: 'Leave the footer', actions: ['edit_footer'], result: 'deny' }] })
    const agent = authenticateAgent(s.ctx, made.secret, null)
    const before = (await callOperation(s.ctx, agent, 'get_brand', {})) as { revision: number }
    expect(await code(() => callOperation(s.ctx, agent, 'apply_kit_look', { kit: 'atelier', reason: REASON }))).toBe('forbidden')
    const after = (await callOperation(s.ctx, agent, 'get_brand', {})) as { revision: number }
    expect(after.revision).toBe(before.revision)
  })
})

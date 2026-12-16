import { describe, expect, it } from 'vitest'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { createPage, getPage } from '../server/services/pages'
import { createTemplate, getTemplateRules, readTemplateDoc, requireTemplate } from '../server/services/templates'
import { STARTER_TEMPLATES } from '../server/services/seed-data'
import { ContactDetails } from '../shared/blocks/library'
import { callOperation, world } from './agent-helpers'

const REASON = 'The owner asked for visiting hours on the page.'
const PROPS = ContactDetails.sample as Record<string, unknown>
/** The allow-list sealed before later library sections, including Contact details, were added. */
const ORIGINAL_LIBRARY = ['Hero', 'VideoHero', 'RichText', 'TextAndImage', 'Image', 'Gallery', 'Quote', 'Stats', 'CardGrid', 'CallToAction', 'FAQ', 'DonationEmbed', 'Embed']

describe('contact details on stock page types', () => {
  it('is allowed on Home, Standard and Campaign', () => {
    for (const key of ['home', 'standard', 'campaign'] as const) {
      expect(STARTER_TEMPLATES[key]?.allowedBlocks).toContain('ContactDetails')
    }
    expect(STARTER_TEMPLATES.story?.allowedBlocks).not.toContain('ContactDetails')
  })

  it('lets an agent add_component it on a stock page, and a person add it through the same validation', async () => {
    const w = await world()
    for (const key of ['home', 'standard', 'campaign']) expect(getTemplateRules(w.ctx, key)?.allowedBlocks).toContain('ContactDetails')
    expect(getTemplateRules(w.ctx, 'story')?.allowedBlocks).not.toContain('ContactDetails')

    const added = callOperation(w.ctx, w.agent, 'add_component', { path: '/events', type: 'ContactDetails', props: PROPS, reason: REASON }) as {
      result: { sections_now: { type: string }[] }
    }
    expect(added.result.sections_now.some((section) => section.type === 'ContactDetails')).toBe(true)
    expect(getPage(w.ctx, w.pageId).doc.blocks.find((block) => block.type === 'ContactDetails')?.props).toEqual(PROPS)

    const visit = createPage(w.ctx, w.editor, { title: 'Visit', template: 'standard', slug: 'visit' }).page
    const gui = invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', {
      page_id: visit.id,
      base_revision: 0, reason: 'Autosaved in the page editor',
      ops: [{ op: 'add_block', block: { type: 'ContactDetails', props: PROPS } }],
    }) as { doc: { blocks: { type: string; props: Record<string, unknown> }[] } }
    expect(gui.doc.blocks.find((block) => block.type === 'ContactDetails')?.props).toEqual(PROPS)

    const templateId = createTemplate(
      w.ctx,
      'leaflet',
      { schemaVersion: 1, label: 'Leaflet', allowedBlocks: ORIGINAL_LIBRARY, requiredBlocks: [], startingBlocks: [] },
      w.admin.id,
    )
    expect(readTemplateDoc(w.ctx, requireTemplate(w.ctx, templateId)).allowedBlocks).not.toContain('ContactDetails')
    expect(getTemplateRules(w.ctx, 'leaflet')?.allowedBlocks).toContain('ContactDetails')

    const leaflet = createPage(w.ctx, w.editor, { title: 'Leaflet', template: 'leaflet', slug: 'leaflet' }).page
    const onOld = callOperation(w.ctx, w.agent, 'add_component', { path: '/leaflet', type: 'ContactDetails', props: PROPS, reason: REASON }) as {
      result: { sections_now: { type: string }[] }
    }
    expect(onOld.result.sections_now.some((section) => section.type === 'ContactDetails')).toBe(true)

    const leafletVisit = createPage(w.ctx, w.editor, { title: 'Leaflet visit', template: 'leaflet', slug: 'leaflet-visit' }).page
    const onOldGui = invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', {
      page_id: leafletVisit.id,
      base_revision: 0, reason: 'Autosaved in the page editor',
      ops: [{ op: 'add_block', block: { type: 'ContactDetails', props: PROPS } }],
    }) as { doc: { blocks: { type: string }[] } }
    expect(onOldGui.doc.blocks.some((block) => block.type === 'ContactDetails')).toBe(true)
    expect(getPage(w.ctx, leaflet.id).doc.blocks.filter((block) => block.type === 'ContactDetails')).toHaveLength(1)
  })
})

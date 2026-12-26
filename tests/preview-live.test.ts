import { describe, expect, it } from 'vitest'
import { getBrand, writeBrandDraft } from '../server/services/brand'
import { renderLivePreview } from '../server/services/draft-preview'
import { runJobsOnce } from '../server/services/jobs'
import { applyPageOps, createPage, getPage } from '../server/services/pages'
import { createPublishHandler } from '../server/services/publish'
import { publishPage } from '../server/services/publish-now'
import { createSitePart, getSitePart } from '../server/services/site-parts'
import { writeSitePartDraft } from '../server/services/site-parts/draft'
import { IMG, setup } from './helpers'

const handlers = {
  publish: createPublishHandler(),
  send_email: { run: () => ({ skipped: true }) },
  purge_cache: { run: () => ({ skipped: true }) },
}

async function drainPublish(ctx: ReturnType<typeof setup>['ctx']) {
  for (let i = 0; i < 20; i++) {
    if ((await runJobsOnce(ctx, handlers)) === 0) return
  }
}

describe('live preview rendering (mode: live)', () => {
  it('returns published: false and html: null for an unpublished page', async () => {
    const s = setup()
    const { page } = createPage(s.ctx, s.admin, { title: 'Unpublished Draft', template: 'standard' })
    const result = await renderLivePreview(s.ctx, page.id)
    expect(result).toEqual({
      html: null,
      published: false,
      draftBrand: false,
      draftSiteParts: false,
    })
  })

  it('renders the published version without subsequent draft page, brand, or site-part edits', async () => {
    const s = setup()
    const bannerId = createSitePart(s.ctx, 'banner', 'main', 'Site banner', s.admin, { live: true })
    const { page } = createPage(s.ctx, s.admin, { title: 'Live Preview Page', template: 'standard', slug: 'live-preview' })
    const initial = applyPageOps(s.ctx, s.admin, page.id, 0, [
      { op: 'add_block', block: { type: 'Hero', props: { heading: 'Published Headline v1', image: IMG } } },
    ])
    const heroId = initial.doc.blocks[0]!.id

    publishPage(s.ctx, s.admin, page.id)
    await drainPublish(s.ctx)
    expect(getPage(s.ctx, page.id).page.publishedVersionId).toBeTruthy()

    // Make subsequent unpublished draft edits to the page, brand, and banner site part.
    const latest = getPage(s.ctx, page.id)
    applyPageOps(s.ctx, s.admin, page.id, latest.revision, [
      { op: 'update_props', blockId: heroId, props: { heading: 'Unpublished Draft Headline v2' } },
    ])
    const currentBrand = getBrand(s.ctx)
    writeBrandDraft(s.ctx, s.admin, currentBrand.revision, {
      ...currentBrand.doc,
      customCss: '.unpublished-draft-brand{color:#abcdef}',
    })
    const banner = getSitePart(s.ctx, bannerId)
    writeSitePartDraft(s.ctx, s.admin, bannerId, banner.revision, {
      schemaVersion: 1,
      enabled: true,
      message: 'Unpublished draft banner text',
      link: null,
      tone: 'info',
    })

    const live = await renderLivePreview(s.ctx, page.id)
    expect(live.published).toBe(true)
    expect(live.draftBrand).toBe(false)
    expect(live.draftSiteParts).toBe(false)
    expect(live.html).toContain('Published Headline v1')
    expect(live.html).not.toContain('Unpublished Draft Headline v2')
    expect(live.html).not.toContain('unpublished-draft-brand')
    expect(live.html).not.toContain('Unpublished draft banner text')
    expect(live.html).not.toContain('/analytics.js')
    expect(live.html).not.toContain('/search.js')
    expect(live.html).toContain('/api/v1/preview/media/')
  })
})

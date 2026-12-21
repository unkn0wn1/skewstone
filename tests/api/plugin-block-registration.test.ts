// A self-installed plugin block on a site created after boot must show up in the agent catalogue at once,
// render, stay off every other site, and still be there after the process starts again.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { emptyPageDoc } from '../../shared/page'
import { fixtureCoreRange } from '../plugin-core-range'
import { Client } from './client'
import { startMultisite, type Multisite } from './multisite-fixture'

const TYPE = 'aau-sponsorship-bar/SponsorshipBar'
const REASON = 'The owner asked for the sponsorship bar.'
const MARKUP = 'Our sponsors'

let m: Multisite
let firstSlug = ''
let secret = ''

function pluginFiles(): Record<string, string> {
  const manifest = {
    id: 'aau-sponsorship-bar',
    name: 'Sponsorship bar',
    version: '0.1.0',
    sitebuilder: fixtureCoreRange,
    permissions: ['blocks'],
    csp: { img: [], frame: [], script: [], connect: [], font: [] },
    scripts: ['assets/bar.js'],
    blocks: [{
      type: 'SponsorshipBar',
      v: 1,
      label: 'Sponsorship bar',
      category: 'Text',
      props: { type: 'object', fields: { heading: { type: 'string', max: 80, required: true } } },
      template: 'bar.html',
      example: { heading: MARKUP },
    }],
  }
  return {
    'plugin.json': JSON.stringify(manifest),
    'bar.html': `<section class="sponsorship-bar">{{ heading }}</section>\n`,
    'assets/bar.js': '/* sponsorship bar */\n',
  }
}

async function agent(method: string, path: string, body?: Record<string, unknown>) {
  const res = await fetch(`${m.server.baseUrl}/agent/s/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${secret}`,
      ...(method === 'GET' ? {} : { 'content-type': 'application/json' }),
    },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  })
  const payload = await res.json() as {
    error?: { message?: string }
    blocks?: { type: string }[]
    components?: { type: string }[]
    page_types?: { key: string; allowed_section_types: string[] }[]
    result?: { page_id?: string }
    doc?: { allowedBlocks?: string[] }
  }
  return { ok: res.ok && !payload.error, status: res.status, body: payload }
}

function blockTypes(body: { blocks?: { type: string }[] }): string[] {
  return (body.blocks ?? []).map((block) => block.type)
}

async function seesBlock(slug: string): Promise<boolean> {
  const catalog = await agent('GET', `${slug}/v1/plugins/catalog`)
  const listed = await agent('GET', `${slug}/v1/components?detail=summary&types=${encodeURIComponent(TYPE)}`)
  return catalog.ok && blockTypes(catalog.body).includes(TYPE) && listed.ok && (listed.body.components ?? []).some((row) => row.type === TYPE)
}

async function previewHtml(): Promise<string> {
  const doc = emptyPageDoc('Sponsors')
  doc.blocks = [{ id: 'b_bar0001', type: TYPE, v: 1, props: { heading: MARKUP } }]
  const rendered = await m.op.post('/s/harbour/preview/render', { doc })
  expect(rendered.status, JSON.stringify(rendered.body)).toBe(200)
  return String(rendered.body.html)
}

beforeAll(async () => {
  m = await startMultisite({ SITEBUILDER_AGENT_GATEWAY: '1' })
  const sites = await m.op.get('/sites')
  firstSlug = (sites.body.sites as { slug: string }[]).map((site) => site.slug).find((slug) => slug !== 'harbour')!
  const minted = await m.op.post('/agent/tokens', { name: 'Plugin blocks', access: 'draft' })
  if (minted.status !== 200) throw new Error(`token: ${minted.status} ${JSON.stringify(minted.body)}`)
  secret = minted.body.secret as string
}, 120_000)

afterAll(async () => {
  await m?.server.stop()
})

describe('plugin blocks on a site created after boot', () => {
  it('registers the block for that site only, and keeps it across enable, disable and a restart', async () => {
    const installed = await agent('POST', 'harbour/v1/manage/plugins/install', { files: pluginFiles(), trust_scripts: true, reason: REASON })
    expect(installed.ok, JSON.stringify(installed.body)).toBe(true)
    expect(installed.body).toMatchObject({ status: 'enabled', pluginId: 'aau-sponsorship-bar' })

    // update_page_type checks the runtime registry (assertKnownBlocks), which is what the Page Types screen edits.
    // install publishes every page type, so the draft stays locked until that job finishes.
    const story = await agent('GET', 'harbour/v1/manage/page-types/get?key=story')
    expect(story.ok, JSON.stringify(story.body)).toBe(true)
    const storyBlocks = [...new Set([...(story.body.doc?.allowedBlocks ?? []), TYPE])]
    const storyUpdate = () => agent('POST', 'harbour/v1/manage/page-types/update', { key: 'story', set: { allowedBlocks: storyBlocks }, reason: REASON })
    let updated = await storyUpdate()
    for (let i = 0; i < 40 && !updated.ok && (updated.body.error?.message ?? '').includes('being published'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      updated = await storyUpdate()
    }
    expect(updated.ok, JSON.stringify(updated.body)).toBe(true)
    const foreignStory = await agent('GET', `${firstSlug}/v1/manage/page-types/get?key=story`)
    expect(foreignStory.ok, JSON.stringify(foreignStory.body)).toBe(true)
    const foreignType = await agent('POST', `${firstSlug}/v1/manage/page-types/update`, {
      key: 'story',
      set: { allowedBlocks: [...new Set([...(foreignStory.body.doc?.allowedBlocks ?? []), TYPE])] },
      reason: REASON,
    })
    expect(foreignType.ok, JSON.stringify(foreignType.body)).toBe(false)
    expect(foreignType.body.error?.message ?? '').toContain('not in the library')

    // The page type editor reads this catalogue, not list_page_types.
    const gui = await m.op.get<{ blocks?: { type: string }[] }>('/s/harbour/plugins/catalog')
    expect(gui.status, JSON.stringify(gui.body)).toBe(200)
    expect((gui.body.blocks ?? []).map((block) => block.type)).toContain(TYPE)
    const otherGui = await m.op.get<{ blocks?: { type: string }[] }>(`/s/${firstSlug}/plugins/catalog`)
    expect(otherGui.status, JSON.stringify(otherGui.body)).toBe(200)
    expect((otherGui.body.blocks ?? []).map((block) => block.type)).not.toContain(TYPE)

    expect(await seesBlock('harbour')).toBe(true)
    const allowed = (installed.body as { pageTypes?: { allowed?: string[] } }).pageTypes?.allowed ?? []
    expect(allowed).toContain('standard')
    // install writes the draft and queues a publish. list_page_types reads the published rules, so it can lag one worker tick.
    let listed = false
    for (let i = 0; i < 40 && !listed; i++) {
      const pageTypes = await agent('GET', 'harbour/v1/page-types')
      expect(pageTypes.ok, JSON.stringify(pageTypes.body)).toBe(true)
      const byKey = new Map((pageTypes.body.page_types ?? []).map((pageType) => [pageType.key, pageType]))
      listed = allowed.every((key) => (byKey.get(key)?.allowed_section_types ?? []).includes(TYPE))
      if (!listed) await new Promise((resolve) => setTimeout(resolve, 100))
    }
    expect(listed).toBe(true)

    const created = await agent('POST', 'harbour/v1/edits/create-page', {
      title: 'Sponsors',
      page_type: 'standard',
      slug: 'sponsors',
      sections: [{ type: TYPE, props: { heading: MARKUP } }],
      reason: REASON,
    })
    expect(created.ok, JSON.stringify(created.body)).toBe(true)
    const pageId = created.body.result?.page_id
    expect(pageId).toBeTruthy()
    const added = await agent('POST', 'harbour/v1/edits/add-component', { page_id: pageId, type: TYPE, props: { heading: 'Also our sponsors' }, reason: REASON })
    expect(added.ok, JSON.stringify(added.body)).toBe(true)

    const html = await previewHtml()
    expect(html).toContain('<section class="sponsorship-bar">Our sponsors</section>')
    // Preview does not run the package script. It names the plugin and says the widget runs once published.
    expect(html).toContain('data-plugin-preview="aau-sponsorship-bar"')
    expect(html).toContain('This widget runs once the page is published.')

    expect(await seesBlock(firstSlug)).toBe(false)
    const foreign = await agent('POST', `${firstSlug}/v1/edits/add-component`, { path: '/', type: TYPE, props: { heading: MARKUP }, reason: REASON })
    expect(foreign.ok, JSON.stringify(foreign.body)).toBe(false)

    const disabled = await agent('POST', 'harbour/v1/manage/plugins/enabled', { plugin_id: 'aau-sponsorship-bar', enabled: false, reason: REASON })
    expect(disabled.ok, JSON.stringify(disabled.body)).toBe(true)
    expect(await seesBlock('harbour')).toBe(false)
    const refused = await agent('POST', 'harbour/v1/edits/add-component', { page_id: pageId, type: TYPE, props: { heading: MARKUP }, reason: REASON })
    expect(refused.ok).toBe(false)

    const enabled = await agent('POST', 'harbour/v1/manage/plugins/enabled', { plugin_id: 'aau-sponsorship-bar', enabled: true, reason: REASON })
    expect(enabled.ok, JSON.stringify(enabled.body)).toBe(true)
    expect(await seesBlock('harbour')).toBe(true)

    await m.server.restart()
    expect(await seesBlock('harbour')).toBe(true)
    const again = await previewHtml()
    expect(again).toContain('<section class="sponsorship-bar">Our sponsors</section>')
    expect(again).toContain('data-plugin-preview="aau-sponsorship-bar"')
    expect(await seesBlock(firstSlug)).toBe(false)

    const removed = await agent('POST', 'harbour/v1/manage/plugins/remove', { plugin_id: 'aau-sponsorship-bar', reason: REASON })
    expect(removed.ok, JSON.stringify(removed.body)).toBe(true)
    expect(await seesBlock('harbour')).toBe(false)
    const afterRemove = await agent('POST', 'harbour/v1/edits/add-component', { page_id: pageId, type: TYPE, props: { heading: MARKUP }, reason: REASON })
    expect(afterRemove.ok).toBe(false)
  }, 120_000)
})

// The showcase look is a shape and two section defaults. The builder and an agent write the same fields.
import { describe, expect, it } from 'vitest'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { SHOWCASE_DEFAULTS, SHOWCASE_SHAPE, showcaseLook } from '../shared/showcase-look'
import { callOperation } from './agent-helpers'
import { setup } from './helpers'

const REASON = 'The owner asked for the showcase look.'

function stored(site: ReturnType<typeof setup>) {
  const brand = invoke(site.ctx, guiPrincipal(site.editor), 'get_brand', {}) as { doc: { theme: string; shape?: unknown } }
  const styles = invoke(site.ctx, guiPrincipal(site.editor), 'list_component_styles', {}) as {
    components: { type: string; defaults: Record<string, unknown> }[]
  }
  const wanted = Object.keys(SHOWCASE_DEFAULTS)
  return {
    theme: brand.doc.theme,
    shape: brand.doc.shape,
    defaults: Object.fromEntries(styles.components.filter((item) => wanted.includes(item.type)).map((item) => [item.type, item.defaults])),
  }
}

describe('showcase look', () => {
  it('is the shape and the defaults a kit would store', () => {
    const look = showcaseLook()
    expect(look.edit_brand.set).toEqual({ theme: 'showcase', shape: SHOWCASE_SHAPE })
    expect(look.component_styles).toEqual([
      { type: 'Hero', defaults: { size: 'medium' } },
      { type: 'Stats', defaults: { layout: 'plain' } },
    ])
  })

  it('applying it in the builder and through an agent stores the same settings', () => {
    const look = showcaseLook()
    const gui = setup()
    const agentSite = setup()

    const brand = invoke(gui.ctx, guiPrincipal(gui.editor), 'get_brand', {}) as { revision: number; doc: Record<string, unknown> }
    invoke(gui.ctx, guiPrincipal(gui.editor), 'edit_brand', {
      baseRevision: brand.revision,
      ops: [{ op: 'replace', doc: { ...brand.doc, ...look.edit_brand.set } }],
    })
    for (const style of look.component_styles) {
      invoke(gui.ctx, guiPrincipal(gui.editor), 'set_component_style', { type: style.type, defaults: style.defaults })
    }

    const token = createAgentToken(agentSite.ctx, agentSite.editor, { name: 'Showcase', access: 'draft', rules: [] })
    const agent = authenticateAgent(agentSite.ctx, token.secret, null)
    callOperation(agentSite.ctx, agent, 'edit_brand', { set: look.edit_brand.set, reason: REASON })
    for (const style of look.component_styles) {
      callOperation(agentSite.ctx, agent, 'set_component_style', { type: style.type, defaults: style.defaults, reason: REASON })
    }

    expect(stored(agentSite)).toEqual(stored(gui))
    expect(stored(gui)).toEqual({
      theme: 'showcase',
      shape: SHOWCASE_SHAPE,
      defaults: { Hero: { size: 'medium' }, Stats: { layout: 'plain' } },
    })
  })
})

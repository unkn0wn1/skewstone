import { afterEach, describe, expect, it } from 'vitest'
import { agentGatewayFlag } from '../shared/agent-gateway-flag'
import { agentGatewayEnabled } from '../server/utils/agent'

const saved = process.env.SITEBUILDER_AGENT_GATEWAY
afterEach(() => {
  if (saved === undefined) delete process.env.SITEBUILDER_AGENT_GATEWAY
  else process.env.SITEBUILDER_AGENT_GATEWAY = saved
})

describe('SITEBUILDER_AGENT_GATEWAY', () => {
  it('is on when unset or 1, and off when 0', () => {
    delete process.env.SITEBUILDER_AGENT_GATEWAY
    expect(agentGatewayFlag()).toBe(true)
    expect(agentGatewayEnabled()).toBe(true)
    process.env.SITEBUILDER_AGENT_GATEWAY = '1'
    expect(agentGatewayFlag()).toBe(true)
    expect(agentGatewayEnabled()).toBe(true)
    process.env.SITEBUILDER_AGENT_GATEWAY = '0'
    expect(agentGatewayFlag()).toBe(false)
    expect(agentGatewayEnabled()).toBe(false)
  })

  it('reads the usual ways of saying off', () => {
    for (const value of ['0', 'false', 'FALSE', 'off', 'No', ' 0 ']) expect(agentGatewayFlag({ SITEBUILDER_AGENT_GATEWAY: value })).toBe(false)
    for (const value of ['1', 'true', 'on', '']) expect(agentGatewayFlag({ SITEBUILDER_AGENT_GATEWAY: value })).toBe(true)
  })
})

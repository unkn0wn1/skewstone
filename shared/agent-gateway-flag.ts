// Parse SITEBUILDER_AGENT_GATEWAY in one place. Unset or 1 is on; 0 is off.
// Demo-mode Host checks and Cloudflare Access bypass still sit on top of this.

const OFF = new Set(['0', 'false', 'off', 'no'])

/** True unless the operator turned the gateway off. "0", "false", "off" and "no" (any case) are off. */
export function agentGatewayFlag(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.SITEBUILDER_AGENT_GATEWAY?.trim().toLowerCase()
  return value === undefined || !OFF.has(value)
}

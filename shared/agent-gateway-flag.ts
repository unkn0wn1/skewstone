// Parse SITEBUILDER_AGENT_GATEWAY in one place. Unset or 1 is on; 0 is off.
// Demo-mode Host checks and Cloudflare Access bypass still sit on top of this.

/** True unless the operator set SITEBUILDER_AGENT_GATEWAY=0. Unset and 1 are on. */
export function agentGatewayFlag(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SITEBUILDER_AGENT_GATEWAY !== '0'
}

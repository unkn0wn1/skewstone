import { assertDemoHostsConfigured } from './demo-hosts'
import { assertDemoTurnstileConfigured } from './turnstile'

/** True only when this process is the public demo. Unset everywhere else, including tests. */
export function demoMode(): boolean {
  return process.env.SITEBUILDER_DEMO_MODE === '1'
}

/** Demo start: Turnstile, then the hostnames. There is no built-in domain. */
export function assertDemoConfigured(): void {
  assertDemoTurnstileConfigured()
  assertDemoHostsConfigured()
}

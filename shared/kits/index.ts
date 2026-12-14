// The kits a site can be created from. Riverside and Lumenvale are the public demo.
// Riverside's look is Haven's brand, theme and per-type defaults. Lumenvale keeps its own look.
// Haven, Ledger, Atelier and Gather are separate starters. They do not replace the demo pages.
import { atelier } from './atelier'
import { gather } from './gather'
import { haven } from './haven'
import { ledger } from './ledger'
import { lumenvale } from './lumenvale'
import { riverside } from './riverside'
import { siteKitSchema, type SiteKit } from './schema'

function kit(data: unknown): SiteKit {
  return siteKitSchema.parse(data)
}

export const SITE_KITS = {
  riverside: kit(riverside),
  lumenvale: kit(lumenvale),
  haven: kit(haven),
  ledger: kit(ledger),
  atelier: kit(atelier),
  gather: kit(gather),
}

/**
 * Old template names. Each one is that kit's key, so `riverside` and `lumenvale` still select those kits.
 */
export const SITE_KIT_ALIASES = {
  riverside: 'riverside',
  lumenvale: 'lumenvale',
} as const satisfies Record<string, keyof typeof SITE_KITS>

/** Keys a caller may pass, aliases included. */
export function siteKitNames(): string[] {
  const names = Object.keys(SITE_KITS)
  for (const alias of Object.keys(SITE_KIT_ALIASES)) if (!names.includes(alias)) names.push(alias)
  return names
}

export function resolveSiteKit(name: string): SiteKit | undefined {
  if (Object.hasOwn(SITE_KITS, name)) return SITE_KITS[name as keyof typeof SITE_KITS]
  const key = SITE_KIT_ALIASES[name as keyof typeof SITE_KIT_ALIASES]
  return key ? SITE_KITS[key] : undefined
}

export function unknownKitMessage(name: string): string {
  return `There is no kit called "${name}". Kits: ${siteKitNames().join(', ')}.`
}

export { siteKitSchema, type SiteKit }

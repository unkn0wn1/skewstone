// The kits a site can be created from. Riverside and Lumenvale are the public demo, ported without a look change.
import { lumenvale } from './lumenvale'
import { riverside } from './riverside'
import { siteKitSchema, type SiteKit } from './schema'

function kit(data: unknown): SiteKit {
  return siteKitSchema.parse(data)
}

export const SITE_KITS = {
  riverside: kit(riverside),
  lumenvale: kit(lumenvale),
}

export { siteKitSchema, type SiteKit }

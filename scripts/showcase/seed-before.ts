// Seed the untouched "before" copy of the Riverside base, for side-by-side shots.
//   tsx scripts/showcase/seed-before.ts <dataDir>
// Requires SITEBUILDER_SITES_ROOT_DOMAIN, SITEBUILDER_ORIGIN, SITEBUILDER_DEMO_RIVERSIDE_HOST and
// SITEBUILDER_DEMO_CORPORATE_HOST. There is no built-in hostname.
import { buildDemoGolden } from '../../server/services/demo-golden'
const out = process.argv[2]
if (!out) throw new Error('Usage: tsx scripts/showcase/seed-before.ts <dataDir>')
console.log('seeded', await buildDemoGolden(out, { readOnly: false }))

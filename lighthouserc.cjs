// Lighthouse CI for the published sites (mobile, 3 runs, median).
// URLs come from the manifest scripts/site-quality-serve.ts writes. Each site's `lighthouse` list is the pages that run collects.
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

/** The score lives in shared/budgets.ts. This file is CJS, so it reads that const. */
function budget(name) {
  const src = readFileSync(join(__dirname, 'shared/budgets.ts'), 'utf8')
  const match = src.match(new RegExp(`export const ${name} = ([0-9.]+)`))
  if (!match) throw new Error(`shared/budgets.ts has no numeric constant ${name}`)
  return Number(match[1])
}

const manifestPath = process.env.SITE_QUALITY_MANIFEST ?? '.data/site-quality/manifest.json'
/** @type {{ origin: string, lighthouse: string[] }[]} */
let sites
try {
  sites = JSON.parse(readFileSync(manifestPath, 'utf8'))
} catch (err) {
  throw new Error(`Site-quality manifest not found at ${manifestPath}. Run: npx tsx scripts/site-quality-serve.ts\n${err}`)
}
if (!Array.isArray(sites)) throw new Error(`${manifestPath} is not a site-quality manifest.`)

/** @type {import('@lhci/cli').Config} */
module.exports = {
  ci: {
    collect: {
      url: sites.flatMap((site) => site.lighthouse.map((path) => new URL(path, site.origin).href)),
      numberOfRuns: 3,
      settings: {
        formFactor: 'mobile',
        screenEmulation: { mobile: true, width: 360, height: 640, deviceScaleFactor: 2, disabled: false },
        // Quiet CI: no Chrome noise about missing GPU.
        chromeFlags: '--no-sandbox --disable-dev-shm-usage --headless=new',
      },
    },
    assert: {
      // Riverside golden baseline (mobile, 3-run median): perf 0.99–1.00, a11y 1.00,
      // best-practices 1.00. SEO category stays ~0.69 because the demo sets noindex;
      // LHCI cannot exclude is-crawlable from that score, so assert the other SEO audits
      // individually and leave is-crawlable off (do not make the golden indexable for CI).
      assertions: {
        'categories:performance': ['error', { minScore: budget('LIGHTHOUSE_PERFORMANCE_MIN') }],
        'categories:accessibility': ['error', { minScore: 0.95 }],
        'categories:best-practices': ['error', { minScore: 0.95 }],
        'is-crawlable': 'off',
        'document-title': ['error', { minScore: 1 }],
        'meta-description': ['error', { minScore: 1 }],
        'http-status-code': ['error', { minScore: 1 }],
        'link-text': ['error', { minScore: 1 }],
        'crawlable-anchors': ['error', { minScore: 1 }],
        'hreflang': ['error', { minScore: 1 }],
        'canonical': ['error', { minScore: 1 }],
        'robots-txt': ['error', { minScore: 1 }],
        'image-alt': ['error', { minScore: 1 }],
      },
    },
    upload: {
      target: 'filesystem',
      outputDir: '.lighthouseci',
    },
  },
}

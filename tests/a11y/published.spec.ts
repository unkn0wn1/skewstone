import { AxeBuilder } from '@axe-core/playwright'
import type { NodeResult, Result } from 'axe-core'
import { expect, test } from 'playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SITE_QUALITY_MANIFEST, readSiteQualityManifest } from '../../scripts/site-quality-manifest'

// The same manifest Lighthouse reads. Paths are the kit's pages.
const sites = readSiteQualityManifest(process.env.SITE_QUALITY_MANIFEST ?? SITE_QUALITY_MANIFEST)

function pageName(path: string): string {
  if (path === '/') return 'home'
  return path.replace(/^\/|\/$/g, '').replaceAll('/', '-')
}

const outDir = 'tests/a11y-results'
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

function selector(target: NodeResult['target']): string {
  return target.flat().join(' ')
}

function describe(violations: Result[]): string {
  return violations
    .map((violation) => {
      const where = violation.nodes.map((node) => selector(node.target)).join(', ')
      return `${violation.id} (${violation.impact}): ${violation.help}${where ? ` [${where}]` : ''}`
    })
    .join('\n')
}

for (const site of sites) {
  for (const path of site.paths) {
    const name = pageName(path)
    test(`axe ${site.kit}: ${name} (${path})`, async ({ page }) => {
      const url = new URL(path, site.origin).href
      const res = await page.goto(url, { waitUntil: 'networkidle' })
      expect(res?.ok(), `GET ${url} failed`).toBeTruthy()

      const results = await new AxeBuilder({ page }).withTags(tags).analyze()

      mkdirSync(outDir, { recursive: true })
      writeFileSync(join(outDir, `axe-${site.kit}-${name}.json`), `${JSON.stringify(results, null, 2)}\n`)

      const serious = results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
      const noted = results.violations.filter((violation) => violation.impact !== 'serious' && violation.impact !== 'critical')
      const notedIds = [...new Set(noted.map((violation) => violation.id))]
      console.log(`axe published/${site.kit}/${name}: ${serious.length} serious/critical; ${noted.length} moderate/minor${notedIds.length ? ` (${notedIds.join(', ')})` : ''}`)
      expect(describe(serious), 'serious/critical axe violations').toBe('')
    })
  }
}

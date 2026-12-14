import { AxeBuilder } from '@axe-core/playwright'
import type { NodeResult, Result } from 'axe-core'
import { expect, test } from 'playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const themes = [
  {
    theme: 'showcase',
    origin: process.env.SITE_QUALITY_ORIGIN ?? 'http://127.0.0.1:4173',
    pages: [
      { name: 'home', path: '/' },
      { name: 'about', path: '/about/' },
      { name: 'stories', path: '/stories/' },
      { name: 'give-food', path: '/give-food/' },
      { name: 'get-food', path: '/get-food/' },
    ],
  },
  {
    theme: 'default',
    origin: process.env.SITE_QUALITY_DEFAULT_ORIGIN ?? 'http://127.0.0.1:4174',
    pages: [
      { name: 'home', path: '/' },
      { name: 'about', path: '/about/' },
      { name: 'services', path: '/services/' },
      { name: 'news', path: '/news/' },
      { name: 'news-story', path: '/news/harbour-district-heat-network/' },
      { name: 'contact', path: '/contact/' },
    ],
  },
  {
    theme: 'haven',
    origin: process.env.SITE_QUALITY_HAVEN_ORIGIN ?? 'http://127.0.0.1:4175',
    pages: [
      { name: 'home', path: '/' },
      { name: 'about', path: '/about/' },
      { name: 'get-help', path: '/get-help/' },
      { name: 'give', path: '/give/' },
      { name: 'volunteer', path: '/volunteer/' },
      { name: 'stories', path: '/stories/' },
      { name: 'story', path: '/stories/sample/' },
    ],
  },
  {
    theme: 'ledger',
    origin: process.env.SITE_QUALITY_LEDGER_ORIGIN ?? 'http://127.0.0.1:4176',
    pages: [
      { name: 'home', path: '/' },
      { name: 'services', path: '/services/' },
      { name: 'service', path: '/services/advice/' },
      { name: 'prices', path: '/prices/' },
      { name: 'about', path: '/about/' },
      { name: 'contact', path: '/contact/' },
    ],
  },
  {
    theme: 'atelier',
    origin: process.env.SITE_QUALITY_ATELIER_ORIGIN ?? 'http://127.0.0.1:4178',
    pages: [
      { name: 'home', path: '/' },
      { name: 'work', path: '/work/' },
      { name: 'sample', path: '/work/sample/' },
      { name: 'studio', path: '/studio/' },
      { name: 'contact', path: '/contact/' },
    ],
  },
  {
    theme: 'gather',
    origin: process.env.SITE_QUALITY_GATHER_ORIGIN ?? 'http://127.0.0.1:4177',
    pages: [
      { name: 'home', path: '/' },
      { name: 'whats-on', path: '/whats-on/' },
      { name: 'event', path: '/whats-on/sample-event/' },
      { name: 'hire', path: '/hire/' },
      { name: 'join', path: '/join/' },
    ],
  },
] as const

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

for (const theme of themes) {
  for (const pageSpec of theme.pages) {
    test(`axe ${theme.theme}: ${pageSpec.name} (${pageSpec.path})`, async ({ page }) => {
      const url = new URL(pageSpec.path, theme.origin).href
      const res = await page.goto(url, { waitUntil: 'networkidle' })
      expect(res?.ok(), `GET ${url} failed`).toBeTruthy()

      const results = await new AxeBuilder({ page }).withTags(tags).analyze()

      mkdirSync(outDir, { recursive: true })
      writeFileSync(join(outDir, `axe-${theme.theme}-${pageSpec.name}.json`), `${JSON.stringify(results, null, 2)}\n`)

      const serious = results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
      const noted = results.violations.filter((violation) => violation.impact !== 'serious' && violation.impact !== 'critical')
      const notedIds = [...new Set(noted.map((violation) => violation.id))]
      console.log(`axe published/${theme.theme}/${pageSpec.name}: ${serious.length} serious/critical; ${noted.length} moderate/minor${notedIds.length ? ` (${notedIds.join(', ')})` : ''}`)
      expect(describe(serious), 'serious/critical axe violations').toBe('')
    })
  }
}

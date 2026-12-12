import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from 'playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const pages = [
  { name: 'home', path: '/' },
  { name: 'about', path: '/about/' },
  { name: 'stories', path: '/stories/' },
  { name: 'give-food', path: '/give-food/' },
] as const

const outDir = 'tests/a11y-results'

for (const pageSpec of pages) {
  test(`axe: ${pageSpec.name} (${pageSpec.path})`, async ({ page }) => {
    const res = await page.goto(pageSpec.path, { waitUntil: 'networkidle' })
    expect(res?.ok(), `GET ${pageSpec.path} failed`).toBeTruthy()

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()

    mkdirSync(outDir, { recursive: true })
    writeFileSync(join(outDir, `axe-${pageSpec.name}.json`), `${JSON.stringify(results, null, 2)}\n`)

    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect(
      serious,
      serious.map((v) => `${v.id} (${v.impact}): ${v.help}`).join('\n') || 'serious/critical axe violations',
    ).toEqual([])
  })
}

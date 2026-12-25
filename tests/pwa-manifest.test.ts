import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const PUBLIC_DIR = join(process.cwd(), 'public')
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

describe('PWA manifest and static icons', () => {
  it('ships a valid standalone manifest.webmanifest with existing PNG icons', () => {
    const manifestPath = join(PUBLIC_DIR, 'manifest.webmanifest')
    expect(existsSync(manifestPath)).toBe(true)

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      name: string
      short_name: string
      description: string
      start_url: string
      scope: string
      display: string
      background_color: string
      theme_color: string
      icons: { src: string; sizes: string; type: string; purpose?: string }[]
    }

    expect(manifest.name).toBe('Skewstone')
    expect(manifest.short_name).toBe('Skewstone')
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(manifest.display).toBe('standalone')
    expect(manifest.background_color).toBe('#030712')
    expect(manifest.theme_color).toBe('#1a56db')
    expect(Array.isArray(manifest.icons)).toBe(true)
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2)

    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('/')).toBe(true)
      const iconFile = join(PUBLIC_DIR, icon.src.slice(1))
      expect(existsSync(iconFile)).toBe(true)
      const bytes = readFileSync(iconFile)
      expect(bytes.subarray(0, 8).equals(PNG_MAGIC)).toBe(true)
    }

    expect(existsSync(join(PUBLIC_DIR, 'icon.svg'))).toBe(true)
    const appleTouch = join(PUBLIC_DIR, 'apple-touch-icon.png')
    expect(existsSync(appleTouch)).toBe(true)
    expect(readFileSync(appleTouch).subarray(0, 8).equals(PNG_MAGIC)).toBe(true)
  })
})

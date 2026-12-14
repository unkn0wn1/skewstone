import { describe, expect, it } from 'vitest'
import { safeNext } from '../app/utils/safe-next'

describe('safeNext', () => {
  it('keeps a path on this site', () => {
    expect(safeNext('/pages')).toBe('/pages')
    expect(safeNext('/s/harbour/pages?x=1')).toBe('/s/harbour/pages?x=1')
  })

  it('refuses another host, a scheme, or anything that is not a path', () => {
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', 'pages', '', undefined, ['/pages']]) {
      expect(safeNext(bad), String(bad)).toBeNull()
    }
  })
})

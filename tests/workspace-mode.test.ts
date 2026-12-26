import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  WORKSPACE_MODE_STORAGE_KEY,
  readWorkspaceMode,
  resolveDefaultWorkspaceMode,
  workspaceHomePath,
  writeWorkspaceMode,
} from '../app/utils/workspace-mode'
import { plainPathTarget } from '../app/utils/site-switcher'

describe('workspace mode smart default and helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('defaults to publisher when AI is available, and classic when AI is unavailable', () => {
    expect(resolveDefaultWorkspaceMode({ saved: null, aiAvailable: true, canReadPages: true })).toBe('publisher')
    expect(resolveDefaultWorkspaceMode({ saved: null, aiAvailable: false, canReadPages: true })).toBe('classic')
  })

  it('honours an explicit saved pin over AI availability', () => {
    expect(resolveDefaultWorkspaceMode({ saved: 'classic', aiAvailable: true, canReadPages: true })).toBe('classic')
    expect(resolveDefaultWorkspaceMode({ saved: 'publisher', aiAvailable: false, canReadPages: true })).toBe('publisher')
  })

  it('always falls back to classic when the user cannot read pages', () => {
    expect(resolveDefaultWorkspaceMode({ saved: null, aiAvailable: true, canReadPages: false })).toBe('classic')
    expect(resolveDefaultWorkspaceMode({ saved: 'publisher', aiAvailable: true, canReadPages: false })).toBe('classic')
  })

  it('builds single-site and multisite workspace home paths', () => {
    expect(workspaceHomePath('publisher')).toBe('/publisher')
    expect(workspaceHomePath('classic')).toBe('/pages')
    expect(workspaceHomePath('publisher', null)).toBe('/publisher')
    expect(workspaceHomePath('publisher', 'harbour')).toBe('/s/harbour/publisher')
    expect(workspaceHomePath('classic', 'harbour')).toBe('/s/harbour/pages')

    const sites = [
      { slug: 'riverside', legacy: true },
      { slug: 'harbour', legacy: false },
    ]
    expect(plainPathTarget('/', false, sites, 'harbour', 'riverside', 'publisher')).toBe('/s/harbour/publisher')
    expect(plainPathTarget('/', false, sites, 'harbour', 'riverside', 'classic')).toBe('/s/harbour/pages')
    expect(plainPathTarget('/', false, sites, 'harbour', 'riverside')).toBe('/s/harbour/pages')
  })

  it('reads and writes localStorage safely and ignores storage errors or invalid values', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v)
        },
      },
    })
    expect(readWorkspaceMode()).toBeNull()
    writeWorkspaceMode('publisher')
    expect(store.get(WORKSPACE_MODE_STORAGE_KEY)).toBe('publisher')
    expect(readWorkspaceMode()).toBe('publisher')
    writeWorkspaceMode('classic')
    expect(readWorkspaceMode()).toBe('classic')
    store.set(WORKSPACE_MODE_STORAGE_KEY, 'invalid-mode')
    expect(readWorkspaceMode()).toBeNull()

    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('SecurityError')
        },
        setItem: () => {
          throw new Error('QuotaExceededError')
        },
      },
    })
    expect(readWorkspaceMode()).toBeNull()
    expect(() => writeWorkspaceMode('publisher')).not.toThrow()
  })
})

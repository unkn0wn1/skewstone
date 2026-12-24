import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent, ref, type Ref } from 'vue'
import { useColorMode } from '../app/composables/useColorMode'
import { THEME_STORAGE_KEY } from '../app/utils/theme'

declare global {
  function useState<T>(key: string, init?: () => T): Ref<T>
}

function mountComposable<T>(setup: () => T) {
  let result!: T
  const { createApp } = createRenderer({
    patchProp() {},
    insert() {},
    remove() {},
    createElement: (tag) => ({ tag }),
    createText: (text) => ({ text }),
    createComment: (text) => ({ text }),
    setText() {},
    setElementText() {},
    parentNode: () => null,
    nextSibling: () => null,
  })
  const app = createApp(defineComponent({
    setup() {
      result = setup()
      return () => null
    },
  }))
  app.mount({ tag: 'root' })
  return { result, unmount: () => app.unmount() }
}

let stateStore: Map<string, Ref<unknown>>

beforeEach(() => {
  stateStore = new Map()
  vi.stubGlobal('useState', <T>(key: string, init: () => T) => {
    if (!stateStore.has(key)) stateStore.set(key, ref(init()))
    return stateStore.get(key) as Ref<T>
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useColorMode', () => {
  it('falls back to system when localStorage.getItem throws, and cleans up the media listener on unmount without warnings', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const listeners = new Set<(event: MediaQueryListEvent) => void>()
    const addEventListener = vi.fn((_event: string, fn: (event: MediaQueryListEvent) => void) => { listeners.add(fn) })
    const removeEventListener = vi.fn((_event: string, fn: (event: MediaQueryListEvent) => void) => { listeners.delete(fn) })

    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => { throw new Error('SecurityError: storage denied') }),
      setItem: vi.fn(() => { throw new Error('SecurityError: storage denied') }),
    })
    vi.stubGlobal('window', {
      matchMedia: vi.fn(() => ({ matches: true, addEventListener, removeEventListener })),
    })

    const mounted = mountComposable(() => useColorMode())
    expect(mounted.result.preference.value).toBe('system')
    expect(mounted.result.resolved.value).toBe('dark')
    expect(addEventListener).toHaveBeenCalledTimes(1)
    expect(listeners.size).toBe(1)

    // System preference change updates resolved theme.
    for (const fn of listeners) fn({ matches: false } as MediaQueryListEvent)
    expect(mounted.result.resolved.value).toBe('light')

    // Cycling works even when localStorage.setItem throws.
    mounted.result.cycle()
    expect(mounted.result.preference.value).toBe('light')
    mounted.result.cycle()
    expect(mounted.result.preference.value).toBe('dark')
    expect(mounted.result.resolved.value).toBe('dark')

    // Unmount removes the media listener with zero Vue lifecycle warnings.
    mounted.unmount()
    expect(removeEventListener).toHaveBeenCalledTimes(1)
    expect(listeners.size).toBe(0)
    expect(warn).not.toHaveBeenCalled()
  })

  it('reads a stored theme preference on mount', () => {
    const addEventListener = vi.fn()
    const removeEventListener = vi.fn()
    const getItem = vi.fn((key: string) => (key === THEME_STORAGE_KEY ? 'dark' : null))
    const setItem = vi.fn()

    vi.stubGlobal('localStorage', { getItem, setItem })
    vi.stubGlobal('window', {
      matchMedia: vi.fn(() => ({ matches: false, addEventListener, removeEventListener })),
    })

    const mounted = mountComposable(() => useColorMode())
    expect(getItem).toHaveBeenCalledWith(THEME_STORAGE_KEY)
    expect(mounted.result.preference.value).toBe('dark')
    expect(mounted.result.resolved.value).toBe('dark')

    mounted.result.setPreference('light')
    expect(setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, 'light')
    expect(mounted.result.resolved.value).toBe('light')

    mounted.unmount()
    expect(removeEventListener).toHaveBeenCalledTimes(1)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent } from 'vue'
import { useAutosave } from '../app/composables/useAutosave'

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

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useAutosave', () => {
  it('debounces rapid edits and saves once with autosave: true', async () => {
    vi.useFakeTimers()
    const save = vi.fn(async () => 'ok')
    const onSaved = vi.fn()
    const autosave = useAutosave({ delayMs: 500, save, onSaved })

    expect(autosave.dirty.value).toBe(false)
    expect(autosave.saving.value).toBe(false)

    autosave.schedule()
    expect(autosave.dirty.value).toBe(true)
    await vi.advanceTimersByTimeAsync(300)
    autosave.schedule()
    await vi.advanceTimersByTimeAsync(499)
    expect(save).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith({ autosave: true })
    expect(onSaved).toHaveBeenCalledWith('ok', { superseded: false })
    expect(autosave.dirty.value).toBe(false)
    expect(autosave.saving.value).toBe(false)
  })

  it('triggers a follow-up save when an edit arrives mid-save and marks the first response superseded', async () => {
    vi.useFakeTimers()
    let revision = 1
    let currentDoc = 'v1'
    const sent: { revision: number; doc: string }[] = []
    const statuses: string[] = []
    const resolvers: ((rev: number) => void)[] = []

    const autosave = useAutosave<number>({
      delayMs: 400,
      save() {
        sent.push({ revision, doc: currentDoc })
        return new Promise((resolve) => { resolvers.push(resolve) })
      },
      onSaved(nextRev, { superseded }) {
        revision = nextRev
        statuses.push(superseded ? 'superseded' : 'saved')
      },
    })

    autosave.schedule()
    await vi.advanceTimersByTimeAsync(400)
    expect(sent).toEqual([{ revision: 1, doc: 'v1' }])
    expect(autosave.saving.value).toBe(true)

    // Newer edit arrives while save #1 is in flight.
    currentDoc = 'v2'
    autosave.schedule()

    resolvers[0]!(2)
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1]).toEqual({ revision: 2, doc: 'v2' })
    expect(statuses).toEqual(['superseded'])
    expect(autosave.dirty.value).toBe(true)

    resolvers[1]!(3)
    await vi.waitFor(() => expect(autosave.dirty.value).toBe(false))
    expect(statuses).toEqual(['superseded', 'saved'])
    expect(revision).toBe(3)
    expect(autosave.saving.value).toBe(false)
  })

  it('serializes concurrent flush() calls and waits for follow-up edits before resolving', async () => {
    let currentDoc = 'first'
    const calls: { doc: string; autosave: boolean }[] = []
    const resolvers: (() => void)[] = []

    const autosave = useAutosave<void>({
      delayMs: 600,
      save({ autosave: isAutosave }) {
        calls.push({ doc: currentDoc, autosave: isAutosave })
        return new Promise((resolve) => { resolvers.push(resolve) })
      },
    })

    autosave.markDirty()
    const firstFlush = autosave.flush({ autosave: true })
    expect(calls).toEqual([{ doc: 'first', autosave: true }])

    // Edit arrives and explicit flush() is called while first save is in flight.
    currentDoc = 'second'
    autosave.markDirty()
    let secondFlushDone = false
    const secondFlush = autosave.flush().then(() => { secondFlushDone = true })

    resolvers[0]!()
    await vi.waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1]).toEqual({ doc: 'second', autosave: false })
    expect(secondFlushDone).toBe(false)

    resolvers[1]!()
    await Promise.all([firstFlush, secondFlush])
    expect(secondFlushDone).toBe(true)
    expect(autosave.dirty.value).toBe(false)
  })

  it('reset() cancels pending timers, clears dirty, and ignores stale in-flight results', async () => {
    vi.useFakeTimers()
    const resolvers: ((value: string) => void)[] = []
    const onSaved = vi.fn()
    const save = vi.fn(() => new Promise<string>((resolve) => { resolvers.push(resolve) }))

    const autosave = useAutosave({ delayMs: 500, save, onSaved })

    // Cancels pending timer.
    autosave.schedule()
    expect(autosave.dirty.value).toBe(true)
    autosave.reset()
    expect(autosave.dirty.value).toBe(false)
    await vi.advanceTimersByTimeAsync(500)
    expect(save).not.toHaveBeenCalled()

    // Ignores stale response from before reset.
    autosave.markDirty()
    const pending = autosave.flush()
    expect(save).toHaveBeenCalledTimes(1)
    autosave.reset()
    expect(autosave.dirty.value).toBe(false)
    resolvers[0]!('stale')
    await pending
    expect(onSaved).not.toHaveBeenCalled()
    expect(autosave.dirty.value).toBe(false)
  })

  it('stops retrying on error and keeps dirty true', async () => {
    const onError = vi.fn()
    const save = vi.fn(async () => { throw new Error('network down') })
    const autosave = useAutosave({ delayMs: 400, save, onError })

    autosave.markDirty()
    await autosave.flush()
    expect(save).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(autosave.dirty.value).toBe(true)
    expect(autosave.saving.value).toBe(false)
  })

  it('flushes pending edits on unmount by default, skips when clean or flushOnUnmount is false, and never warns outside a component', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    // Outside a component: no lifecycle warning.
    const standalone = useAutosave({ delayMs: 400, save: vi.fn(async () => {}) })
    standalone.schedule()
    standalone.cancel()
    expect(warn).not.toHaveBeenCalled()

    // Inside a component: flushes dirty edits on unmount.
    const saveDirty = vi.fn(async () => {})
    const mountedDirty = mountComposable(() => useAutosave({ delayMs: 600, save: saveDirty }))
    mountedDirty.result.schedule()
    expect(saveDirty).not.toHaveBeenCalled()
    mountedDirty.unmount()
    await vi.waitFor(() => expect(saveDirty).toHaveBeenCalledTimes(1))
    expect(saveDirty).toHaveBeenCalledWith({ autosave: false })

    // Inside a component: does not flush when clean.
    const saveClean = vi.fn(async () => {})
    const mountedClean = mountComposable(() => useAutosave({ delayMs: 600, save: saveClean }))
    mountedClean.unmount()
    await vi.advanceTimersByTimeAsync(1000)
    expect(saveClean).not.toHaveBeenCalled()

    // Inside a component with flushOnUnmount: false: cancels timer without saving.
    const saveNoFlush = vi.fn(async () => {})
    const mountedNoFlush = mountComposable(() => useAutosave({ delayMs: 600, save: saveNoFlush, flushOnUnmount: false }))
    mountedNoFlush.result.schedule()
    mountedNoFlush.unmount()
    await vi.advanceTimersByTimeAsync(1000)
    expect(saveNoFlush).not.toHaveBeenCalled()

    expect(warn).not.toHaveBeenCalled()
  })
})

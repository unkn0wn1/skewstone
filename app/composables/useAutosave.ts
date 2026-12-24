import { computed, getCurrentInstance, onBeforeUnmount, ref, type ComputedRef, type Ref } from 'vue'

export interface AutosaveSavedMeta {
  superseded: boolean
}

export interface AutosaveRunContext {
  autosave: boolean
}

export interface UseAutosaveOptions<T> {
  delayMs: number
  canSave?: () => boolean
  save: (ctx: AutosaveRunContext) => Promise<T>
  onSaved?: (result: T, meta: AutosaveSavedMeta) => void | Promise<void>
  onError?: (err: unknown) => void | Promise<void>
  flushOnUnmount?: boolean
}

export interface UseAutosaveReturn {
  dirty: ComputedRef<boolean>
  saving: ComputedRef<boolean>
  markDirty: () => void
  schedule: () => void
  flush: (opts?: { autosave?: boolean }) => Promise<void>
  reset: () => void
  cancel: () => void
}

interface AutosaveState<T> {
  options: UseAutosaveOptions<T>
  editSeq: Ref<number>
  savedSeq: Ref<number>
  savingRef: Ref<boolean>
  resetGen: number
}

async function runAttempt<T>(state: AutosaveState<T>, autosave: boolean): Promise<boolean> {
  const { options, editSeq, savedSeq, savingRef } = state
  if (options.canSave && !options.canSave()) return false
  const startResetGen = state.resetGen
  const targetSeq = editSeq.value
  savingRef.value = true
  try {
    const result = await options.save({ autosave })
    if (state.resetGen === startResetGen) {
      savedSeq.value = Math.max(savedSeq.value, targetSeq)
      await options.onSaved?.(result, { superseded: editSeq.value > targetSeq })
    }
    return true
  } catch (err) {
    if (state.resetGen === startResetGen) await options.onError?.(err)
    return false
  } finally {
    savingRef.value = false
  }
}

export function useAutosave<T>(options: UseAutosaveOptions<T>): UseAutosaveReturn {
  const state: AutosaveState<T> = {
    options,
    editSeq: ref(0),
    savedSeq: ref(0),
    savingRef: ref(false),
    resetGen: 0,
  }
  const dirty = computed(() => state.editSeq.value > state.savedSeq.value)
  const saving = computed(() => state.savingRef.value)
  let timer: ReturnType<typeof setTimeout> | null = null
  let inflight: Promise<void> | null = null
  let pendingAutosave = true

  function clearTimer() {
    if (!timer) return
    clearTimeout(timer)
    timer = null
  }

  function markDirty() {
    state.editSeq.value += 1
  }

  function schedule() {
    markDirty()
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      void flush({ autosave: true })
    }, options.delayMs)
  }

  function reset() {
    state.resetGen += 1
    clearTimer()
    state.savedSeq.value = state.editSeq.value
    pendingAutosave = true
  }

  async function flush(opts?: { autosave?: boolean }): Promise<void> {
    clearTimer()
    const autosave = opts?.autosave ?? false
    if (inflight) {
      if (!autosave) pendingAutosave = false
      while (inflight) await inflight
    }
    if (state.editSeq.value <= state.savedSeq.value) return
    if (options.canSave && !options.canSave()) return
    const run = (async () => {
      let currentAutosave = autosave
      pendingAutosave = true
      while (state.editSeq.value > state.savedSeq.value) {
        clearTimer()
        if (!(await runAttempt(state, currentAutosave))) break
        currentAutosave = pendingAutosave
        pendingAutosave = true
      }
    })()
    inflight = run
    try {
      await run
    } finally {
      if (inflight === run) {
        inflight = null
        pendingAutosave = true
      }
    }
  }

  if (getCurrentInstance()) {
    onBeforeUnmount(() => {
      clearTimer()
      if (options.flushOnUnmount !== false && state.editSeq.value > state.savedSeq.value) void flush()
    })
  }

  return { dirty, saving, markDirty, schedule, flush, reset, cancel: clearTimer }
}

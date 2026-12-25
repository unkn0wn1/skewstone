<script setup lang="ts">
import type { AssistantNeedsYou, AssistantState } from '../../composables/useAssistant'
import type { PublisherChatLine } from '../../composables/usePublisherChat'
import type { PublisherPageDetail } from '../../composables/usePublisherWorkspace'

const STARTER_PROMPTS = [
  'Tighten the headline and intro',
  'Make the copy warmer and clearer',
  'Add a clear call-to-action',
  'Review accessibility and SEO',
] as const

const props = defineProps<{
  activePage: PublisherPageDetail | null
  aiAvailable: boolean
  aiMessage: string | null
  state: AssistantState
  streaming: boolean
  lines: PublisherChatLine[]
  needsYou: AssistantNeedsYou | null
  draft: string
  error: string
  canManageSettings: boolean
}>()

const emit = defineEmits<{
  'update:draft': [value: string]
  send: [text: string]
  stop: []
}>()

const scrollEl = ref<HTMLElement | null>(null)

const statusBadge = computed(() => {
  if (!props.aiAvailable) return { label: props.state === 'off' ? 'AI off' : 'Unavailable', tone: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400' }
  if (props.state === 'thinking') return { label: 'Thinking…', tone: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' }
  if (props.state === 'working') return { label: 'Editing page…', tone: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' }
  if (props.state === 'checking') return { label: 'Checking preview…', tone: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300' }
  if (props.state === 'needs_you') return { label: 'Needs your input', tone: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' }
  return { label: 'Ready', tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' }
})

const needsYouMessage = computed(() => {
  if (!props.needsYou) return ''
  const result = props.needsYou.result
  if (typeof result.question === 'string') return result.question
  if (typeof result.message === 'string') return result.message
  if (typeof result.reason === 'string') return result.reason
  return 'The assistant needs your input before continuing.'
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    if (props.draft.trim()) emit('send', props.draft)
  }
}

function submitDraft() {
  if (props.draft.trim()) emit('send', props.draft)
}

watch(
  () => props.lines.length,
  () => {
    void nextTick(() => {
      if (scrollEl.value) scrollEl.value.scrollTop = scrollEl.value.scrollHeight
    })
  },
)
</script>

<template>
  <section class="flex min-h-0 w-full shrink-0 flex-col border-r border-builder-line bg-builder-paper lg:w-[400px] xl:w-[430px]" aria-label="AI publishing chat" data-testid="publisher-chat-pane">
    <div class="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-builder-line px-4">
      <div class="flex min-w-0 items-center gap-2">
        <UiIcon name="sparkles" :size="15" class="text-blue-600 dark:text-blue-400" />
        <span class="truncate text-xs font-semibold text-builder-ink">{{ activePage?.title ?? 'Assistant' }}</span>
        <span v-if="activePage" class="hidden truncate font-mono text-[11px] text-builder-muted sm:inline">{{ activePage.path }}</span>
      </div>
      <span class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium" :class="statusBadge.tone">{{ statusBadge.label }}</span>
    </div>

    <div ref="scrollEl" class="flex-1 space-y-3 overflow-y-auto px-4 py-4">
      <div
        v-if="!aiAvailable"
        class="rounded-xl border border-builder-line bg-builder-wash/70 p-4 text-sm text-builder-ink"
        data-testid="publisher-ai-unavailable"
      >
        <p class="m-0 font-semibold">AI assistant isn't active yet</p>
        <p class="mt-1.5 mb-0 text-xs leading-relaxed text-builder-muted">
          {{ aiMessage || 'Connect an OpenAI-compatible key or Sign in with xAI to edit pages through conversation.' }}
        </p>
        <NuxtLink
          v-if="canManageSettings"
          to="/settings/ai"
          class="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white no-underline transition hover:bg-blue-700"
        >
          Open AI settings
        </NuxtLink>
      </div>

      <div v-else-if="lines.length === 0" class="flex flex-col gap-4 py-4">
        <div>
          <h2 class="m-0 text-base font-semibold text-builder-ink">What would you like to improve?</h2>
          <p class="mt-1 mb-0 text-xs leading-relaxed text-builder-muted">
            Ask for copy edits, new sections, layout polish, or accessibility checks. Changes appear live in the preview.
          </p>
        </div>
        <div class="flex flex-col gap-2">
          <button
            v-for="prompt in STARTER_PROMPTS"
            :key="prompt"
            type="button"
            class="rounded-xl border border-builder-line bg-builder-paper px-3.5 py-2.5 text-left text-xs font-medium text-builder-ink transition hover:border-blue-300 hover:bg-blue-50/50 dark:hover:border-blue-700 dark:hover:bg-blue-950/30"
            :disabled="!activePage"
            @click="emit('send', prompt)"
          >
            {{ prompt }}
          </button>
        </div>
      </div>

      <template v-for="item in lines" :key="item.id">
        <div v-if="item.kind === 'user'" class="flex justify-end">
          <div class="max-w-[85%] rounded-2xl rounded-br-sm bg-blue-600 px-3.5 py-2.5 text-sm leading-relaxed text-white shadow-xs whitespace-pre-wrap">
            {{ item.text }}
          </div>
        </div>
        <div v-else-if="item.kind === 'tool'" class="flex justify-start">
          <span class="inline-flex items-center gap-1.5 rounded-full border border-builder-line bg-builder-wash px-2.5 py-1 text-[11px] font-medium text-builder-muted">
            <span v-if="!item.done" class="size-1.5 animate-pulse rounded-full bg-blue-500" aria-hidden="true" />
            <UiIcon v-else-if="item.ok !== false" name="check" :size="12" class="text-emerald-600 dark:text-emerald-400" />
            <UiIcon v-else name="warning" :size="12" class="text-amber-600 dark:text-amber-400" />
            <span>{{ item.text }}</span>
          </span>
        </div>
        <div v-else class="flex justify-start">
          <div class="max-w-[92%] rounded-2xl rounded-bl-sm bg-slate-100/90 px-3.5 py-2.5 text-sm leading-relaxed text-gray-900 whitespace-pre-wrap dark:bg-gray-800/80 dark:text-gray-100">
            {{ item.text }}
          </div>
        </div>
      </template>

      <div v-if="needsYou" class="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200" role="status">
        <p class="m-0 font-semibold">Needs your input</p>
        <p class="mt-1 mb-0 leading-relaxed">{{ needsYouMessage }}</p>
      </div>

      <div v-if="error" class="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200" role="alert">
        {{ error }}
      </div>
    </div>

    <form class="shrink-0 border-t border-builder-line bg-builder-paper p-3" @submit.prevent="submitDraft">
      <div class="rounded-xl border border-builder-line bg-builder-paper focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20">
        <textarea
          :value="draft"
          rows="2"
          :placeholder="aiAvailable ? 'Ask Skewstone to edit this page…' : 'AI assistant is not configured yet'"
          :disabled="!aiAvailable || !activePage"
          aria-label="Message to assistant"
          class="block w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-sm text-builder-ink placeholder:text-builder-muted focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:opacity-60"
          data-testid="publisher-chat-input"
          @input="emit('update:draft', ($event.target as HTMLTextAreaElement).value)"
          @keydown="onKeydown"
        />
        <div class="flex items-center justify-between px-2.5 pb-2">
          <span class="text-[11px] text-builder-muted">Enter to send · Shift+Enter for new line</span>
          <button
            v-if="streaming"
            type="button"
            class="inline-flex items-center gap-1 rounded-lg bg-gray-900 px-3 py-1 text-xs font-semibold text-white transition hover:bg-gray-700 dark:bg-gray-100 dark:text-gray-900"
            data-testid="publisher-chat-stop"
            @click="emit('stop')"
          >
            Stop
          </button>
          <button
            v-else
            type="submit"
            class="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
            :disabled="!aiAvailable || !activePage || !draft.trim()"
            data-testid="publisher-chat-send"
          >
            Send
          </button>
        </div>
      </div>
    </form>
  </section>
</template>

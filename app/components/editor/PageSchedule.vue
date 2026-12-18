<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { PageAffordances } from '#shared/capabilities'
import { editedSinceLabel, showSchedule, usePageSchedule, viewerTimeLine, type PageScheduleRow } from '../../composables/usePageSchedule'

const props = defineProps<{ pageId: string; affordances: PageAffordances; revision: number }>()
const emit = defineEmits<{ changed: [] }>()

const { timezone, schedules, busy, error, load, schedulePublish, scheduleUnpublish, cancel } = usePageSchedule(
  () => props.pageId,
  () => emit('changed'),
)
const open = ref(false)
const at = ref('')

const pending = computed(() => schedules.value.filter((row) => row.status === 'scheduled'))
const visible = computed(() => showSchedule(props.affordances))

function kindLabel(row: PageScheduleRow): string {
  return row.kind === 'unpublish_page' ? 'Comes offline' : 'Goes live'
}

function canCancel(row: PageScheduleRow): boolean {
  return row.kind === 'unpublish_page' ? props.affordances.cancelUnpublishSchedule : props.affordances.cancelPublishSchedule
}

async function submit(kind: 'publish' | 'unpublish') {
  const when = at.value.slice(0, 16)
  if (when.length < 16) {
    return
  }
  if (kind === 'publish') await schedulePublish(when)
  else await scheduleUnpublish(when)
  if (!error.value) at.value = ''
}

onMounted(() => { void load() })
watch(() => props.revision, () => { void load() })
</script>

<template>
  <div v-if="visible" class="flex min-w-0 basis-full flex-wrap items-center gap-2 sm:basis-auto" data-testid="page-schedule">
    <span class="text-sm text-gray-500 dark:text-gray-400" data-testid="schedule-zone">Schedule, site time {{ timezone }}</span>
    <FwbButton v-if="affordances.schedulePublish || affordances.scheduleUnpublish" size="sm" color="light" data-testid="schedule-open" @click="open = !open">Schedule</FwbButton>
    <template v-if="open">
      <input v-model="at" type="datetime-local" class="min-w-0 rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-white" data-testid="schedule-at" :aria-label="`Time in ${timezone}`" />
      <FwbButton v-if="affordances.schedulePublish" size="sm" color="light" :disabled="busy" data-testid="schedule-publish" @click="submit('publish')">Go live</FwbButton>
      <FwbButton v-if="affordances.scheduleUnpublish" size="sm" color="light" :disabled="busy" data-testid="schedule-unpublish" @click="submit('unpublish')">Come offline</FwbButton>
    </template>
    <ul v-if="pending.length" class="m-0 basis-full list-none space-y-1 p-0 text-sm text-gray-700 dark:text-gray-300" data-testid="schedule-pending">
      <li v-for="row in pending" :key="row.schedule_id" class="flex min-w-0 flex-wrap items-center gap-2">
        <span>{{ kindLabel(row) }} {{ row.at }}</span>
        <span v-if="viewerTimeLine(row.at, row.at_utc)" class="text-gray-500 dark:text-gray-400">{{ viewerTimeLine(row.at, row.at_utc) }}</span>
        <span v-if="row.edited_since" data-testid="schedule-edited-since">{{ editedSinceLabel(row) }}</span>
        <button v-if="canCancel(row)" type="button" class="text-sm text-gray-600 underline dark:text-gray-300" :disabled="busy" data-testid="schedule-cancel" @click="cancel(row.schedule_id)">Cancel</button>
      </li>
    </ul>
    <p v-if="open" class="m-0 basis-full text-sm text-gray-500 dark:text-gray-400">If this page is part of an open change, that whole change goes live.</p>
    <span v-if="error" class="basis-full text-sm text-red-700 dark:text-red-300" role="alert" data-testid="schedule-error">{{ error }}</span>
  </div>
</template>

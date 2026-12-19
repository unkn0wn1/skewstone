// The page editor's schedule control. The page and the component call this; they do not call api().
import { ref } from 'vue'
import type { PageAffordances } from '../../shared/capabilities'
import { api, ApiError } from '../utils/api'

export interface PageScheduleRow {
  schedule_id: string
  kind: string
  page_id: string | null
  at: string
  at_utc: string
  timezone: string
  folded: boolean
  status: string
  edited_since: boolean
  note: string | null
}

type ScheduleFlags = Pick<PageAffordances, 'schedulePublish' | 'scheduleUnpublish' | 'cancelPublishSchedule' | 'cancelUnpublishSchedule'>

const EDITED_SINCE = 'Edited since this was scheduled. The later draft is what will go live.'

export function editedSinceLabel(row: { edited_since: boolean }): string {
  return row.edited_since ? EDITED_SINCE : ''
}

export function showSchedule(flags: ScheduleFlags | null): boolean {
  if (!flags) return false
  return flags.schedulePublish || flags.scheduleUnpublish || flags.cancelPublishSchedule || flags.cancelUnpublishSchedule
}

export function viewerTimeLine(at: string, atUtc: string, format: (iso: string) => string = wallHere): string {
  const local = format(atUtc)
  return local && local !== at ? `Your time ${local}` : ''
}

function wallHere(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  const hour = pick('hour') === '24' ? '00' : pick('hour')
  return `${pick('year')}-${pick('month')}-${pick('day')}T${hour}:${pick('minute')}`
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

export function usePageSchedule(pageId: () => string, onChanged: () => void) {
  const timezone = ref('UTC')
  const schedules = ref<PageScheduleRow[]>([])
  const busy = ref(false)
  const error = ref('')

  async function load() {
    try {
      const body = await api<{ timezone: string; schedules: PageScheduleRow[] }>(`/pages/${pageId()}/schedules`)
      timezone.value = body.timezone || 'UTC'
      schedules.value = body.schedules
    } catch (err) {
      error.value = messageOf(err, 'The schedules could not be loaded.')
    }
  }

  async function refresh() {
    await load()
    onChanged()
  }

  async function run(path: string, body: Record<string, unknown>, fallback: string) {
    busy.value = true
    error.value = ''
    try {
      await api(path, { method: 'POST', body })
      await refresh()
    } catch (err) {
      error.value = messageOf(err, fallback)
    } finally {
      busy.value = false
    }
  }

  function schedulePublish(at: string) {
    return run(`/pages/${pageId()}/schedule-publish`, { at }, 'The page could not be scheduled.')
  }

  function scheduleUnpublish(at: string) {
    return run(`/pages/${pageId()}/schedule-unpublish`, { at }, 'The page could not be scheduled.')
  }

  function cancel(scheduleId: string) {
    return run(`/schedules/${scheduleId}/cancel`, {}, 'The schedule could not be cancelled.')
  }

  return { timezone, schedules, busy, error, load, schedulePublish, scheduleUnpublish, cancel }
}

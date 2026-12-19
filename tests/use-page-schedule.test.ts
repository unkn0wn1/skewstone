import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../app/utils/api'
import { editedSinceLabel, showSchedule, usePageSchedule, type PageScheduleRow } from '../app/composables/usePageSchedule'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const hidden = { schedulePublish: false, scheduleUnpublish: false, cancelPublishSchedule: false, cancelUnpublishSchedule: false }
const offered = { schedulePublish: true, scheduleUnpublish: true, cancelPublishSchedule: true, cancelUnpublishSchedule: true }

const row: PageScheduleRow = {
  schedule_id: 'sch_1',
  kind: 'publish_page',
  page_id: 'page_1',
  at: '2026-12-21T09:00',
  at_utc: '2026-12-21T09:00:00.000Z',
  timezone: 'UTC',
  folded: false,
  status: 'scheduled',
  edited_since: true,
  note: null,
}

beforeEach(() => {
  apiMock.mockReset()
})

describe('usePageSchedule', () => {
  it('hides the control while the page is approved', () => {
    expect(showSchedule(hidden)).toBe(false)
    expect(showSchedule(offered)).toBe(true)
  })

  it('posts the wall time and shows that the draft changed', async () => {
    const screen = usePageSchedule(() => 'page_1', () => undefined)
    apiMock.mockImplementation(async (path: string, init?: { method?: string; body?: unknown }) => {
      const body = init?.body as { at?: string } | undefined
      if (path === '/pages/page_1/schedule-publish') {
        expect(init?.method).toBe('POST')
        expect(body?.at).toBe('2026-12-21T09:00')
        return { schedule: row }
      }
      return { timezone: 'UTC', schedules: [row] }
    })
    await screen.schedulePublish('2026-12-21T09:00')
    expect(screen.error.value).toBe('')
    expect(screen.timezone.value).toBe('UTC')
    expect(screen.schedules.value).toEqual([row])
    expect(editedSinceLabel(screen.schedules.value[0]!)).toBe('Edited since this was scheduled. The later draft is what will go live.')
    expect(editedSinceLabel({ edited_since: false })).toBe('')
  })
})

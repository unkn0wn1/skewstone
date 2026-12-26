import { z } from 'zod'
import { renderDraftPreview, renderLivePreview } from '../../../services/draft-preview'
import { PageMigrationError } from '../../../../shared/page'
import { AppError } from '../../../services/errors'
import { defineApi, parseBody, requireCan } from '../../../utils/api'

// Draw a draft or live published page with the publish renderer, for the editor canvas, Publisher Mode and approval preview.
const schema = z.object({
  mode: z.enum(['draft', 'live']).optional(),
  doc: z.unknown().optional(),
  pageId: z.string().max(64).optional(),
  path: z.string().max(400).optional(),
})

export default defineApi(async (event, ctx) => {
  requireCan(event, 'page.read')
  const body = await parseBody(event, schema)
  try {
    if (body.mode === 'live') {
      if (!body.pageId) {
        throw new AppError('validation_failed', 'Say which page to preview.', [{ path: 'pageId', message: 'Required for live preview.' }])
      }
      return await renderLivePreview(ctx, body.pageId)
    }
    return await renderDraftPreview(ctx, body.doc, { pageId: body.pageId, path: body.path })
  } catch (error) {
    if (error instanceof PageMigrationError) throw new AppError('validation_failed', error.message)
    throw error
  }
})

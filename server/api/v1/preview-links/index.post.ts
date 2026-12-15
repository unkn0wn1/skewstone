import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, parseBody, requireActor } from '../../../utils/api'
import { z } from 'zod'
import { PREVIEW_LINK_SUBJECTS } from '../../../../shared/preview-links'

const schema = z
  .object({
    subject_type: z.enum(PREVIEW_LINK_SUBJECTS),
    subject_id: z.string().min(1).max(80),
    days: z.number().int().min(1).max(30).default(7),
    label: z.string().trim().max(80).nullable().optional(),
  })
  .strict()

export default defineApi(async (event, ctx) =>
  invoke(ctx, guiPrincipal(requireActor(event)), 'create_preview_link', await parseBody(event, schema)),
)

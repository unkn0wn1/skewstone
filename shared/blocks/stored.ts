// A section stored on a page. The page document and Columns both use this shape.
import { z } from 'zod'
import { SECTION_CSS_MAX_BYTES } from '../css/limits'

export const blockIdSchema = z.string().regex(/^b_[a-z0-9]{4,16}$/, { message: 'Not a valid section id.' })

export const storedBlockSchema = z
  .object({
    id: blockIdSchema,
    type: z.string().min(1).max(60),
    v: z.number().int().min(1),
    props: z.record(z.string(), z.unknown()),
    /** Author's CSS. Empty or whitespace is dropped in validatePageDoc, not stored as "". */
    css: z.string().max(SECTION_CSS_MAX_BYTES).optional(),
  })
  .strict()

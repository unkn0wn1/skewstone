// Fields shared by the GUI and MCP create_site schemas. The handler is provisionFromKit.
import { z } from 'zod'
import { resolveSiteKit, siteKitNames, unknownKitMessage } from '../../../shared/kits'

export const kitField = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .superRefine((key, ctx) => {
    if (!resolveSiteKit(key)) ctx.addIssue({ code: 'custom', message: unknownKitMessage(key) })
  })
  .optional()
  .meta({
    description: `A site kit. One of: ${siteKitNames().join(', ')}. Leave out for an empty site. riverside and lumenvale are the kit keys.`,
  })

export const contentField = z.boolean().optional().meta({
  description:
    'With a kit, true includes its pages. Omit it for true. false applies only the look: brand, site parts and per-type defaults. Menus that would point at a page are left out.',
})

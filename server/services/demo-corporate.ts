// Lumenvale Group. The pages, artwork and brand live in the lumenvale site kit.
// News dates are counted back from the build date, so every demo release looks freshly updated.
import { SITE_KITS } from '../../shared/kits'
import type { ActingAs, ServiceCtx } from './context'
import { applyKit } from './kits/apply'

export const CORPORATE_NAME = SITE_KITS.lumenvale.label
export const CORPORATE_SLUG = SITE_KITS.lumenvale.key

/** Fill a fresh site (no pages or page types yet) with Lumenvale and publish it. */
export async function seedCorporate(
  ctx: ServiceCtx,
  actor: ActingAs,
  opts: { mediaDir: string; siteRoot: string; adminUrl?: string; buildDate?: Date },
): Promise<void> {
  await applyKit(SITE_KITS.lumenvale, ctx, actor, opts)
}

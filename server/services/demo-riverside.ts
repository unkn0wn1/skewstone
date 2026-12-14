// Riverside Community Pantry. The pages, photos and brand live in the riverside site kit.
// This applies that kit for the public demo's golden snapshot and the `riverside` site template.
// Demo mode must be off: the hostname and indexing locks would refuse the settings this content needs.
import { SITE_KITS } from '../../shared/kits'
import type { ActingAs, ServiceCtx } from './context'
import { applyKit } from './kits/apply'

export const RIVERSIDE_NAME = SITE_KITS.riverside.label

/** Fill a fresh site (no pages or page types yet) with Riverside and publish it. */
export async function seedRiverside(ctx: ServiceCtx, actor: ActingAs, opts: { mediaDir: string; siteRoot: string; adminUrl?: string }): Promise<void> {
  await applyKit(SITE_KITS.riverside, ctx, actor, opts)
}

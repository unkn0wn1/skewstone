// Kit cards for the New site picker. Read from SITE_KITS. list_site_kits is a separate change and is not used here.
import { HOSTED_FONTS, type HostedFontKey } from '#shared/fonts'
import { SITE_KITS, type SiteKit } from '#shared/kits'

export interface KitPreview {
  key: string
  label: string
  summary: string
  paper: string
  ink: string
  accent: string
  highlight: string
  /** A hosted family name, when the kit names one. */
  font: string | null
}

function previewOf(kit: SiteKit): KitPreview {
  const tokens = kit.look.brand.tokens
  const hosted = kit.look.brand.fonts?.hosted?.[0]
  const font = hosted && hosted in HOSTED_FONTS ? HOSTED_FONTS[hosted as HostedFontKey].family : null
  return {
    key: kit.key,
    label: kit.label,
    summary: kit.summary,
    paper: tokens.paper,
    ink: tokens.ink,
    accent: tokens.accent,
    highlight: tokens.highlight,
    font,
  }
}

export function kitPreviews(): KitPreview[] {
  return Object.values(SITE_KITS).map(previewOf)
}

// The showcase look, expressed the same way a kit stores a look: a shape and the layouts new sections start with.
// The theme sheet in shared/themes.ts keeps only the rules that have no token or variant.
import type { BrandShape } from './theme-css'

/** Closest existing shape tokens to the old showcase :root. See the pull request for the differences. */
export const SHOWCASE_SHAPE: BrandShape = {
  corners: 'round',
  controls: 'pill',
  shadow: 'lifted',
  density: 'airy',
  scale: 'display',
  headings: 'heavy',
  images: 'plain',
}

/** House variants. New sections start here. A section already on a page keeps its own props. */
export const SHOWCASE_DEFAULTS: Record<string, Record<string, unknown>> = {
  Hero: { size: 'medium' },
  Stats: { layout: 'plain' },
}

/** The brand fields and per-type defaults. The builder and an agent both write these through edit_brand and set_component_style. */
export function showcaseLook(): {
  edit_brand: { set: { theme: 'showcase'; shape: BrandShape } }
  component_styles: { type: string; defaults: Record<string, unknown> }[]
} {
  return {
    edit_brand: { set: { theme: 'showcase', shape: { ...SHOWCASE_SHAPE } } },
    component_styles: Object.entries(SHOWCASE_DEFAULTS).map(([type, defaults]) => ({ type, defaults: { ...defaults } })),
  }
}

// A placement names a library photo. Its own alt text wins. Otherwise the photo's alt text and
// decorative flag apply. The focal point is not stored on the placement; it stays on the photo.

export interface ImageAltSource {
  alt?: string | null
  decorative?: boolean | null
}

/** The alt text a placement will publish. Decorative placements announce nothing. */
export function imageAltOf(ref: ImageAltSource, library?: ImageAltSource | null): { decorative: boolean; alt: string } {
  if (ref.decorative === true) return { decorative: true, alt: '' }
  const own = typeof ref.alt === 'string' ? ref.alt.trim() : ''
  if (own) return { decorative: false, alt: own }
  if (library?.decorative === true) return { decorative: true, alt: '' }
  const shared = typeof library?.alt === 'string' ? library.alt.trim() : ''
  return { decorative: false, alt: shared }
}

/** True when the placement, or the library photo it names, already describes the picture. */
export function imageHasAlt(ref: ImageAltSource, library?: ImageAltSource | null): boolean {
  const resolved = imageAltOf(ref, library)
  return resolved.decorative || resolved.alt.length > 0
}

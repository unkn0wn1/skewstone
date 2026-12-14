// Abstract artwork for a kit picture: a gradient field with soft light bands and a fine grid.
// The same drawing Lumenvale used, so a given palette and seed always produce the same SVG.

export type ArtworkPalette = [string, string, string]

export function artworkSvg(palette: ArtworkPalette, seed: number, width = 1600, height = 900): string {
  const [a, b, c] = palette
  let s = seed
  const rand = () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
  const bands = Array.from({ length: 7 }, (_, i) => {
    const y = Math.round(height * (0.15 + rand() * 0.75))
    const h = Math.round(18 + rand() * 90)
    const op = (0.06 + rand() * 0.16).toFixed(2)
    const skew = Math.round(-200 + rand() * 400)
    return `<polygon points="0,${y} ${width},${y + skew} ${width},${y + skew + h} 0,${y + h}" fill="${i % 2 ? c : '#ffffff'}" opacity="${op}"/>`
  }).join('')
  const grid = Array.from({ length: 24 }, (_, i) => `<line x1="${Math.round((i * width) / 24)}" y1="0" x2="${Math.round((i * width) / 24 - 220)}" y2="${height}" stroke="#ffffff" stroke-opacity="0.05" stroke-width="2"/>`).join('')
  const cx = Math.round(width * (0.55 + rand() * 0.3))
  const cy = Math.round(height * (0.2 + rand() * 0.3))
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
<radialGradient id="r" cx="${cx}" cy="${cy}" r="${Math.round(width * 0.45)}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${c}" stop-opacity="0.55"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#r)"/>${grid}${bands}</svg>`
}

// Published HTML names photos by generated media ids. Those ids change every provision.
// Substituting them in order of first appearance leaves the markup, copy and CSS to compare.

const GENERATED_ID = /\b(?:med|emb)_[0-9A-Z]{26}\b|\bb_[a-z0-9]{4,16}\b/g

export function stabilizeHtml(html: string): string {
  const map = new Map<string, string>()
  let media = 0
  let embeds = 0
  let blocks = 0
  return html.replace(GENERATED_ID, (id) => {
    const seen = map.get(id)
    if (seen) return seen
    let next: string
    if (id.startsWith('med_')) next = `med_${String(++media).padStart(26, '0')}`
    else if (id.startsWith('emb_')) next = `emb_${String(++embeds).padStart(26, '0')}`
    else next = `b_${String(++blocks).padStart(8, '0')}`
    map.set(id, next)
    return next
  })
}

// Built-in themes: a named design layer that sits between the base styles and the site's own CSS.
// brand.theme picks one. The site's customCss still loads after it, so a site can adjust any theme.
import { BREAKPOINTS, breakpointMax } from './breakpoints'

const MD_MAX = breakpointMax('md')
const LG = BREAKPOINTS.lg
const LG_MAX = breakpointMax('lg')

export const THEME_KEYS = ['default', 'showcase'] as const
export type ThemeKey = (typeof THEME_KEYS)[number]

export const THEMES: Record<ThemeKey, { label: string; description: string }> = {
  default: { label: 'Default', description: 'The standard Skewstone look.' },
  showcase: {
    label: 'Showcase',
    description: 'Editorial and warm: a dark banner, a heavier hero scrim, serif numbers, cards that lift, a framed text-and-image photo, a plus-and-minus accordion and a radial call-to-action band. Pair it with the showcase shape. The look of showcase.skewstone.com.',
  },
}

/** What the showcase theme still paints. Radii, type scale, spacing and shadow are the shape preset in shared/showcase-look.ts. */
const SHOWCASE_CSS = `body{font-size:18px;line-height:1.65}
.bg-warm{background:var(--band)}
.bg-card{background:var(--surface)}
.banner{background:var(--ink);color:color-mix(in srgb,var(--paper) 86%,transparent)}
.banner-info a{color:var(--highlight);font-weight:600}
.hero-inner::before{content:none}
.hero::after{background:linear-gradient(90deg,color-mix(in srgb,var(--ink) 74%,transparent),color-mix(in srgb,var(--ink) 40%,transparent) 44%,transparent 78%),linear-gradient(to top,color-mix(in srgb,var(--ink) 58%,transparent),transparent 46%),linear-gradient(to bottom,color-mix(in srgb,var(--ink) 56%,transparent),transparent 26%)}
.hero p{color:#fff7ea}
.stat-value{font-family:var(--font-serif,inherit);color:var(--accent)}
.card{display:flex;flex-direction:column;transition:transform .3s,box-shadow .3s}
.card:hover{transform:translateY(-4px);box-shadow:var(--shadow-raised)}
.card.sk-bare{padding-inline:.75rem;margin-inline:-.75rem;transition:transform .3s,box-shadow .3s,background-color .3s}
.card.sk-bare:hover{background:var(--surface);border-radius:var(--radius-card)}
.card picture{display:block;aspect-ratio:3/2;overflow:hidden}
.card img{display:block;width:100%;height:100%;object-fit:cover;transition:transform .7s}
.card:hover img{transform:scale(1.04)}
.card-body{display:flex;flex-direction:column;flex:1}
.card .btn{margin-top:auto;align-self:flex-start;min-height:0;padding:.15rem 0;background:none;color:var(--accent);border-radius:0;box-shadow:none;border-bottom:2px solid color-mix(in srgb,var(--accent) 35%,transparent)}
.card .btn::after{content:"\\2192";margin-left:.5rem}
.card .btn:hover{background:none;color:var(--accent-strong);transform:none;border-bottom-color:var(--accent)}
.card .btn:hover::after{transform:translateX(4px)}
.split picture{position:relative;display:block;isolation:isolate}
.split picture::before{content:"";position:absolute;right:-14px;bottom:-14px;width:62%;height:62%;border-radius:var(--radius-card);background:color-mix(in srgb,var(--highlight) 42%,var(--paper));z-index:-1}
.split-image-left picture::before{right:auto;left:-14px}
.split img{aspect-ratio:4/3;object-fit:cover;border-radius:var(--radius-card);box-shadow:var(--shadow-raised)}
.gallery{grid-template-columns:1fr 1fr}
.gallery picture{display:block;overflow:hidden;aspect-ratio:1;border-radius:var(--radius-media)}
.gallery img{width:100%;height:100%;object-fit:cover}
@media (max-width:${LG_MAX}px){.gallery:has(> :nth-child(3):last-child) > :first-child{grid-column:1/-1;aspect-ratio:16/10}}
@media (min-width:${LG}px){.gallery{grid-template-columns:repeat(3,1fr)}.gallery:has(> :nth-child(4):last-child){grid-template-columns:repeat(4,1fr)}}
.quote{border:0;position:relative;padding:2.4rem 0 0;font-family:var(--font-serif,inherit);font-weight:600;font-size:clamp(24px,3.4vw,38px);line-height:1.2}
.quote::before{content:"\\201C";position:absolute;top:-.35rem;font-size:4.5rem;line-height:1;color:var(--decor)}
.faq{max-width:52rem}
.faq details{padding:0}
.faq details[open]{border-color:color-mix(in srgb,var(--accent) 40%,var(--line));box-shadow:var(--shadow-card)}
.faq summary{display:flex;justify-content:space-between;align-items:center;gap:1rem;list-style:none;padding:1.15rem 1.4rem;font-weight:700}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"+";font-size:1.6rem;line-height:1;font-weight:400;color:var(--accent);transition:transform .2s}
.faq details[open] summary::after{transform:rotate(45deg)}
.faq details>.prose{padding:0 1.4rem 1.3rem;max-width:none}
:where(.cta-band).tone-accent{background:radial-gradient(90% 120% at 88% 0%,color-mix(in srgb,var(--highlight) 36%,var(--accent)),transparent 58%),linear-gradient(160deg,var(--accent),var(--accent-strong))}
section.match-block .match-percent::after{content:" of the goal";font-family:system-ui,sans-serif;font-size:clamp(16px,1.6vw,20px);font-weight:600;color:var(--muted)}
@media (max-width:${MD_MAX}px){
.hero::after{background:linear-gradient(to top,color-mix(in srgb,var(--ink) 82%,transparent),color-mix(in srgb,var(--ink) 48%,transparent) 42%,transparent 72%),linear-gradient(to bottom,color-mix(in srgb,var(--ink) 48%,transparent),transparent 24%)}
.hero .btn,:where(.cta-band) .btn{width:100%}
.card picture{aspect-ratio:16/10}
.split picture::before{right:-8px;bottom:-8px}
.split-image-left picture::before{left:-8px}
}
@media (prefers-reduced-motion:reduce){
.card:hover{transform:none}
.card:hover img{transform:none}
}
`

const THEME_CSS: Record<ThemeKey, string> = { default: '', showcase: SHOWCASE_CSS }

export function isThemeKey(value: unknown): value is ThemeKey {
  return typeof value === 'string' && (THEME_KEYS as readonly string[]).includes(value)
}

/** The CSS a theme adds. Unknown names add nothing.
 *  The showcase sheet no longer starts with :root. omitRoot still drops a leading :root block,
 *  so a brand shape keeps winning if one is added back. */
export function themeLayerCss(theme: string | null | undefined, options?: { omitRoot?: boolean }): string {
  const css = isThemeKey(theme) ? THEME_CSS[theme] : ''
  if (!options?.omitRoot || !css.startsWith(':root{')) return css
  const close = css.indexOf('}')
  if (close < 0) return css
  return css.slice(close + (css[close + 1] === '\n' ? 2 : 1))
}

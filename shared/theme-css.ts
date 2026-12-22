// Public theme CSS. Used by the publish renderer and the editor canvas.
import { BREAKPOINTS, breakpointMax } from './breakpoints'
import { hostedFontFaceCss, type HostedFontKey } from './fonts'

const MD = BREAKPOINTS.md
const LG = BREAKPOINTS.lg
const XL = BREAKPOINTS.xl
const SM_MAX = breakpointMax('sm')
const MD_MAX = breakpointMax('md')
const LG_MAX = breakpointMax('lg')
const XL_MAX = breakpointMax('xl')

export const DEFAULT_THEME_TOKENS = {
  ink: '#1f1b16',
  paper: '#fffaf3',
  muted: '#5c564e',
  accent: '#b5471d',
  accentInk: '#fffaf3',
  line: '#e6dccf',
  band: '#f3ebe1',
  urgent: '#8b1e1e',
  celebrate: '#2e5a3c',
  // Footer gold, written into :root as --highlight. Footer rules read var(--highlight).
  highlight: '#f3b53f',
} as const
export type ThemeTokens = { [K in keyof typeof DEFAULT_THEME_TOKENS]: string }

export const DEFAULT_BODY_FONT = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
export type ThemeFonts = { body: string; heading: string | null; hosted?: readonly HostedFontKey[] }

export const BUNDLE_ID = "theme-default-5"

/** Brand shape. The first value of each list is today's look. An absent shape uses these and adds no rules. */
export const SHAPE_CORNERS = ['soft', 'none', 'subtle', 'round'] as const
export const SHAPE_CONTROLS = ['pill', 'rounded', 'square'] as const
export const SHAPE_SHADOWS = ['soft', 'none', 'lifted'] as const
export const SHAPE_DENSITIES = ['regular', 'compact', 'airy'] as const
export const SHAPE_SCALES = ['regular', 'calm', 'bold', 'display'] as const
export const SHAPE_HEADINGS = ['heavy', 'regular', 'light', 'caps'] as const
export const SHAPE_IMAGES = ['plain', 'framed'] as const

export type ShapeCorners = (typeof SHAPE_CORNERS)[number]
export type ShapeControls = (typeof SHAPE_CONTROLS)[number]
export type ShapeShadow = (typeof SHAPE_SHADOWS)[number]
export type ShapeDensity = (typeof SHAPE_DENSITIES)[number]
export type ShapeScale = (typeof SHAPE_SCALES)[number]
export type ShapeHeadings = (typeof SHAPE_HEADINGS)[number]
export type ShapeImages = (typeof SHAPE_IMAGES)[number]

export type BrandShape = {
  corners: ShapeCorners
  controls: ShapeControls
  shadow: ShapeShadow
  density: ShapeDensity
  scale: ShapeScale
  headings: ShapeHeadings
  images: ShapeImages
}

export const DEFAULT_BRAND_SHAPE: BrandShape = {
  corners: 'soft',
  controls: 'pill',
  shadow: 'soft',
  density: 'regular',
  scale: 'regular',
  headings: 'heavy',
  images: 'plain',
}

/** --radius-card, --radius-tile, --radius-media. soft is today's 20/14/12. */
export const SHAPE_CORNER_CSS: Record<ShapeCorners, { card: string; tile: string; media: string }> = {
  soft: { card: '20px', tile: '14px', media: '12px' },
  none: { card: '0', tile: '0', media: '0' },
  subtle: { card: '6px', tile: '4px', media: '4px' },
  round: { card: '28px', tile: '20px', media: '18px' },
}

/** --radius-pill. pill is today's 999px. */
export const SHAPE_CONTROL_CSS: Record<ShapeControls, string> = {
  pill: '999px',
  rounded: '10px',
  square: '0',
}

/** --shadow-card and --shadow-raised. none leaves the hairline borders the cards already have. */
export const SHAPE_SHADOW_CSS: Record<ShapeShadow, { card: string; raised: string }> = {
  soft: {
    card: '0 8px 28px color-mix(in srgb, var(--ink) 10%, transparent)',
    raised: '0 12px 36px color-mix(in srgb, var(--ink) 12%, transparent)',
  },
  none: { card: 'none', raised: 'none' },
  lifted: {
    card: '0 16px 40px color-mix(in srgb, var(--ink) 18%, transparent)',
    raised: '0 22px 52px color-mix(in srgb, var(--ink) 22%, transparent)',
  },
}

/** --section-y. regular is today's clamp. compact is about 32–52px, airy about 64–128px. */
export const SHAPE_DENSITY_CSS: Record<ShapeDensity, string> = {
  regular: 'clamp(48px, 6vw, 72px)',
  compact: 'clamp(32px, 4vw, 52px)',
  airy: 'clamp(64px, 8vw, 128px)',
}

/**
 * --fs-display, --fs-h2, --fs-h3, --fs-big. regular is today.
 * display's floors stay small enough that a heading wraps inside the column at 320px
 * (the preferred vw is below the floor there, so the floor is what a phone uses).
 */
export const SHAPE_SCALE_CSS: Record<ShapeScale, { display: string; h2: string; h3: string; big: string }> = {
  regular: {
    display: 'clamp(28px, 6.2vw, 52px)',
    h2: 'clamp(26px, 7vw, 42px)',
    h3: 'clamp(20px, 4.5vw, 28px)',
    big: 'clamp(44px, 13vw, 72px)',
  },
  calm: {
    display: 'clamp(24px, 4.8vw, 40px)',
    h2: 'clamp(22px, 4vw, 32px)',
    h3: 'clamp(18px, 3.2vw, 22px)',
    big: 'clamp(36px, 10vw, 56px)',
  },
  bold: {
    display: 'clamp(32px, 7.4vw, 64px)',
    h2: 'clamp(28px, 6vw, 48px)',
    h3: 'clamp(22px, 4.8vw, 32px)',
    big: 'clamp(52px, 15vw, 88px)',
  },
  display: {
    display: 'clamp(34px, 8.5vw, 84px)',
    h2: 'clamp(30px, 6vw, 56px)',
    h3: 'clamp(22px, 4.2vw, 32px)',
    big: 'clamp(48px, 16vw, 96px)',
  },
}

/**
 * One rule after the theme, only when headings is not heavy.
 * caps changes case with text-transform and leaves the stored text as it was written.
 * .hero h1 and .cta-band h2 set their own tracking, so they are in the selector or the brand would not reach them.
 */
export const SHAPE_HEADING_CSS: Record<ShapeHeadings, string> = {
  heavy: '',
  regular: 'h1, h2, h3, h4, .hero h1, .cta-band h2 { font-weight:600;letter-spacing:0;}',
  light: 'h1, h2, h3, h4, .hero h1, .cta-band h2 { font-weight:400;letter-spacing:0;}',
  caps: 'h1, h2, h3, h4, .hero h1, .cta-band h2 { font-weight:700;letter-spacing:.03em;text-transform:uppercase;}',
}

/** A surface-coloured border and the card shadow on the same photos that use --radius-media. Only when images is framed. */
export const SHAPE_FRAMED_CSS = '.split img, .figure img, .gallery img, .before-after figure img { border:8px solid var(--surface);box-shadow:var(--shadow-card);}'

function shapeOf<T>(map: Record<string, T>, key: string | undefined, fallback: string): T {
  return Object.hasOwn(map, key ?? '') ? map[key as string]! : map[fallback]!
}

/** The single :root block. themeCssFromTokens replaces this whole block, so derived values stay with the brand tokens.
 *  An absent shape, or the default shape, writes today's values so the sheet stays byte-identical.
 *  --fs-h3 is clamp(20px, 4.5vw, 28px): a step between the 17px body and the section h2 scale.
 *  --font-heading is var(--font-body) when the brand has no heading font. */
function rootBlock(tokens: ThemeTokens, shape?: BrandShape, fonts?: ThemeFonts): string {
  const corners = shapeOf(SHAPE_CORNER_CSS, shape?.corners, 'soft')
  const controls = shapeOf(SHAPE_CONTROL_CSS, shape?.controls, 'pill')
  const shadow = shapeOf(SHAPE_SHADOW_CSS, shape?.shadow, 'soft')
  const density = shapeOf(SHAPE_DENSITY_CSS, shape?.density, 'regular')
  const scale = shapeOf(SHAPE_SCALE_CSS, shape?.scale, 'regular')
  return `:root {
  --ink: ${tokens.ink};
  --paper: ${tokens.paper};
  --muted: ${tokens.muted};
  --accent: ${tokens.accent};
  --accent-ink: ${tokens.accentInk};
  --line: ${tokens.line};
  --band: ${tokens.band};
  --urgent: ${tokens.urgent};
  --celebrate: ${tokens.celebrate};
  --highlight: ${tokens.highlight};
  --surface: color-mix(in srgb, var(--paper) 25%, white);
  --accent-strong: color-mix(in srgb, var(--accent) 82%, black);
  --decor: color-mix(in srgb, var(--accent) 45%, var(--highlight));
  --radius-pill: ${controls};
  --radius-card: ${corners.card};
  --radius-tile: ${corners.tile};
  --radius-media: ${corners.media};
  --shadow-card: ${shadow.card};
  --shadow-raised: ${shadow.raised};
  --shadow-selected: 0 4px 14px color-mix(in srgb, var(--decor) 18%, transparent);
  --fs-body: 17px;
  --lh-body: 1.6;
  --fs-display: ${scale.display};
  --fs-h2: ${scale.h2};
  --fs-h3: ${scale.h3};
  --fs-big: ${scale.big};
  --fs-stat: clamp(19px, 5.6vw, 26px);
  --fs-eyebrow: 13px;
  --section-y: ${density};
  --max: 70rem;
  --space: 1.25rem;
  --font-body: ${fonts?.body || DEFAULT_BODY_FONT};
  --font-heading: ${fonts?.heading || 'var(--font-body)'};
}`
}

/** Heading and framed-photo rules. Empty when the shape is absent or still on today's headings and photos. */
function shapeRules(shape?: BrandShape): string {
  if (!shape) return ''
  const parts: string[] = []
  const heading = shapeOf(SHAPE_HEADING_CSS, shape.headings, 'heavy')
  if (heading) parts.push(heading)
  if (shape.images === 'framed') parts.push(SHAPE_FRAMED_CSS)
  if (!parts.length) return ''
  return `${parts.join('\n')}\n`
}

export const THEME_CSS = `${rootBlock(DEFAULT_THEME_TOKENS)}
*, *::before, *::after { box-sizing:border-box;}
html { color-scheme:light;}
body{margin:0;font-family:var(--font-body);font-size:var(--fs-body);line-height:var(--lh-body);color:var(--ink);background:var(--paper);}
h1, h2, h3, h4 { font-weight:800;letter-spacing:-.02em;}
.site-title, h1, h2, h3, h4 { font-family:var(--font-heading);}
img, video { max-width:100%;height:auto;}
a { color:var(--accent);}
.skip { position:absolute;left:-999px;top:0;}
.skip:focus { left:var(--space);top:var(--space);background:var(--paper);padding:.5rem .75rem;z-index:10;}
.wrap, .site-header-inner, .site-footer-inner { width:min(100% - 2 * var(--space), var(--max));margin-inline:auto;}
.banner { padding:.6rem var(--space);text-align:center;font-size:.95rem;}
.banner-info { background:var(--band);}
.banner-urgent { background:var(--urgent);color:var(--accent-ink);}
.banner-celebrate { background:var(--celebrate);color:var(--accent-ink);}
.banner a { color:inherit;}
.site-header { position:relative;border-bottom:1px solid var(--line);}
.site-header-inner { display:flex;align-items:center;gap:12px;padding:.7rem 0;flex-wrap:wrap;}
.site-header-centred .site-header-inner { flex-direction:column;}
.site-header-inner > .nav:not(.nav-hamburger) { flex:1;justify-content:flex-end;min-width:0;}
.site-header-inner > .cta-btn { flex:none;margin-left:8px;}
.nav-hamburger > summary, .hero-reserve .reserve-menu { width:44px;height:44px;padding:0;border:0;border-radius:0;display:grid;place-content:center;gap:5px;background:transparent;cursor:pointer;list-style:none;flex:none;}
.nav-hamburger > summary::-webkit-details-marker, .nav details > summary::-webkit-details-marker { display:none;}
.nav-hamburger > summary:focus-visible { outline:2px solid currentColor;outline-offset:3px;}
.nav-hamburger > summary span, .hero-reserve .reserve-menu span { display:block;width:20px;height:2.5px;border-radius:2px;background:currentColor;transition:transform .2s, opacity .2s;}
.nav-hamburger[open] > summary { background:transparent;}
.nav-hamburger[open] > summary span { background:var(--ink);}
.nav-hamburger[open] > summary span:nth-child(1) { transform:translateY(7.5px) rotate(45deg);}
.nav-hamburger[open] > summary span:nth-child(2) { opacity:0;}
.nav-hamburger[open] > summary span:nth-child(3) { transform:translateY(-7.5px) rotate(-45deg);}
.nav-hamburger .nav-panel { background:#fff;color:var(--ink);border-top:1px solid var(--line);box-shadow:0 18px 30px color-mix(in srgb, var(--ink) 18%, transparent);padding:0 0 20px;margin:0;flex-basis:100%;width:calc(100% + 2 * var(--space));margin-left:calc(-1 * var(--space));}
.nav-hamburger .nav-panel > a, .nav-hamburger .nav-panel > details > summary { display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:56px;padding:0 22px;border-bottom:1px solid var(--line);border-radius:0;background:transparent;font-weight:800;font-size:18px;color:var(--ink);text-decoration:none;}
.nav-hamburger .nav-panel > a.nav-report { color:var(--accent);font-size:15px;font-weight:700;}
.nav-hamburger .nav-panel .nav-chev { width:18px;height:18px;}
.nav-hamburger details[open] > summary { color:var(--accent);box-shadow:none;}
.nav-hamburger .nav-drop { position:static;background:var(--paper);border:0;border-bottom:1px solid var(--line);box-shadow:none;padding:12px 22px 16px;margin:0;}
.nav-hamburger .nav-drop-grid { display:block;}
.nav-hamburger .nav-group-title { display:none;}
.nav-hamburger .nav-mega-links a, .nav-hamburger .nav-panel details > ul a { display:flex;align-items:center;min-height:44px;padding:0;color:var(--ink);font-weight:600;font-size:16px;text-decoration:none;}
.site-header .nav-panel .nav-donate-wide { display:flex;width:calc(100% - 44px);margin:18px 22px 0;border:0;box-shadow:none;}
.site-header-hamburger .nav-hamburger { display:contents;}
.site-header-inner:not(:has(> .cta-btn)) > .nav-hamburger > summary { margin-inline-start:auto;}
.site-title { flex:none;color:inherit;text-decoration:none;font-weight:700;font-size:1.1rem;display:inline-flex;align-items:center;}
.site-logo { display:block;width:auto;height:2.5rem;max-height:2.75rem;max-width:14rem;}
.site-header-dark { background:var(--ink);color:var(--paper);border-bottom-color:color-mix(in srgb, var(--paper) 20%, transparent);}
.site-header-dark .nav summary, .site-header-dark .site-title { color:var(--paper);}
.site-header-dark .nav > a, .site-header-dark .nav > details > summary { color:color-mix(in srgb, var(--paper) 82%, transparent);}
.site-header-dark .nav:not(.nav-mega):not(.nav-hamburger) details > ul { background:var(--ink);color:var(--paper);border-color:color-mix(in srgb, var(--paper) 20%, transparent);}
.site-header-dark .nav-hamburger[open] > summary span { background:var(--paper);}
.site-header-dark .nav-drop, .site-header-dark .nav-hamburger .nav-panel { background:#fff;color:var(--ink);}
.site-header-dark .nav-drop a, .site-header-dark .nav-hamburger .nav-panel a, .site-header-dark .nav-hamburger .nav-panel summary { color:var(--ink);}
.site-footer-dark { background:var(--ink);color:color-mix(in srgb, var(--paper) 82%, transparent);border-top-color:color-mix(in srgb, var(--paper) 20%, transparent);}
.site-footer-dark a { color:var(--paper);}
.site-header-dark .site-logo-fallback-light, .site-footer-dark .site-logo-fallback-light { filter:brightness(0) invert(1);}
.site-header:has(details[open]) { background:var(--paper);color:var(--ink);box-shadow:0 6px 20px color-mix(in srgb, var(--ink) 12%, transparent);}
.site-header-dark:has(details[open]) { background:var(--ink);color:var(--paper);}
.site-header:has(details[open]) .nav > a, .site-header:has(details[open]) .nav > details > summary { text-shadow:none;}
.site-header:has(details[open]) > .site-header-inner > .cta-btn { border-color:transparent;box-shadow:none;}
@media (max-width:${LG_MAX}px) {
  .site-logo { width:auto;height:auto;max-height:2.75rem;max-width:calc(100vw - 16rem);}
  .site-header:not(.site-header-hamburger) > .site-header-inner > .nav:not(.nav-hamburger) { display:none;}
  .site-header-centred .site-header-inner { flex-direction:row;}
  .site-header:not(.site-header-hamburger) > .site-header-inner > .cta-btn { margin-left:auto;}
  .site-header:not(.site-header-hamburger) .nav-hamburger { display:contents;}
}
@media (min-width:${LG}px) {
  .site-header:not(.site-header-hamburger) > .site-header-inner { flex-wrap:nowrap;}
  .site-header-inner > .nav:not(.nav-hamburger) { flex-wrap:nowrap;}
  .site-header:not(.site-header-hamburger) .nav-hamburger { display:none;}
  .site-header-centred .site-header-inner { flex-direction:column;align-items:center;}
  .site-header-centred .nav { justify-content:center;}
  .site-header .nav-mega details { position:static;}
  .site-header .nav-mega .nav-drop { position:absolute;left:0;right:0;top:100%;z-index:6;margin:0;background:#fff;color:var(--ink);border-top:1px solid var(--line);box-shadow:0 24px 40px color-mix(in srgb, var(--ink) 16%, transparent);padding:28px 0 32px;}
  .nav-drop-in { width:min(100% - 2 * var(--space), var(--max));margin-inline:auto;}
  .nav-drop-grid { display:grid;grid-template-columns:270px minmax(0, 1fr);gap:36px;align-items:start;}
  .nav-drop-side { grid-column:1;grid-row:1;}
  .nav-group-title { display:inline-flex;align-items:center;gap:4px;margin:0 0 10px;font-weight:800;font-size:20px;color:var(--ink);text-decoration:none;}
  .nav-mega-links a { display:block;padding:7px 0;color:var(--ink);font-size:16px;line-height:1.35;font-weight:500;text-decoration:none;}
  .nav-drop a:hover { color:var(--accent);}
  .nav:not(.nav-hamburger) details[open] > summary { color:var(--accent);box-shadow:inset 0 -3px 0 var(--accent);border-radius:0;}
  .site-header:has(details[open]) .nav > details > summary:hover { background:var(--band);}
}
.nav { display:flex;gap:4px;flex-wrap:wrap;align-items:center;}
.nav a, .nav summary { font-weight:500;color:var(--muted);text-decoration:none;cursor:pointer;list-style:none;}
.nav > a, .nav > details > summary { display:flex;align-items:center;gap:5px;min-height:44px;padding:0 10px;font-weight:700;font-size:16px;white-space:nowrap;border-radius:var(--radius-pill);}
.nav-mega-links { list-style:none;margin:0;padding:0;position:static;border:0;box-shadow:none;background:transparent;min-width:0;display:block;}
@media (min-width:${XL}px) {
  .nav > a, .nav > details > summary { padding:0 5px;}
}
@media (max-width:${XL_MAX}px) {
  .nav { gap:2px;}
  .nav > a, .nav > details > summary { padding:0 3px;font-size:14px;gap:2px;}
  .site-header-inner { gap:8px;}
  .site-header-inner > .cta-btn { padding-inline:1rem;}
}
.nav:not(.nav-mega) details { position:relative;}
.nav:not(.nav-mega) details > ul { position:absolute;margin:.25rem 0 0;padding:.5rem .75rem;list-style:none;background:var(--paper);border:1px solid var(--line);min-width:10rem;z-index:5;}
.nav-hamburger .nav-panel details > ul { position:static;margin:0;padding:12px 22px 16px;list-style:none;border:0;border-bottom:1px solid var(--line);box-shadow:none;background:var(--paper);min-width:0;z-index:auto;}
.nav-chev { width:14px;height:14px;flex:none;transition:transform .2s;}
details[open] > summary .nav-chev { transform:rotate(180deg);}
.nav-arw { width:16px;height:16px;flex:none;margin-left:4px;}
.nav details[open] > summary { color:var(--accent);}
@media (prefers-reduced-motion: reduce) {
  .nav-chev, .nav-hamburger > summary span { transition:none;}
}
.cta-btn, .btn, .btn-secondary { display:inline-flex;align-items:center;justify-content:center;text-decoration:none;padding:.75rem 1.65rem;border-radius:var(--radius-pill);min-height:48px;font-weight:800;line-height:1.2;transition:background-color .15s, transform .15s;}
.cta-btn, .btn { background:var(--accent);color:var(--accent-ink);border:0;}
.btn-secondary { background:var(--surface);color:var(--ink);border:2px solid var(--line);}
.btn:hover, .cta-btn:hover { background:var(--btn-hover, var(--accent-strong));transform:translateY(-1px);}
.btn:focus-visible, .cta-btn:focus-visible, .btn-secondary:focus-visible { outline:2px solid var(--ink);outline-offset:3px;box-shadow:0 0 0 3px var(--paper);}
.btn:active, .cta-btn:active, .btn-secondary:active { transform:none;}
.btn-secondary:hover { transform:translateY(-1px);}
.cta-band h2 { font-size: clamp(30px, 7.5vw, 52px); line-height: 1.08; letter-spacing: -0.015em; }
.cta-band p { font-size: clamp(17px, 2.4vw, 20px); }
:where(.cta-band) .btn { min-height: 60px; font-size: 20px; }
@media (max-width: ${SM_MAX}px) {
  :where(.cta-band) .btn { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .btn, .cta-btn, .btn-secondary { transition:none;}
  .btn:hover, .cta-btn:hover, .btn-secondary:hover { transform:none;}
}
.hero { position: relative; min-height: min(70vh, 36rem); display: flex; align-items: flex-end; color: #fff; isolation: isolate; overflow-x: clip; }
.hero-carousel { min-height:clamp(22rem, 100vh, 52rem);min-height:clamp(22rem, 100svh, 52rem);overflow:hidden;}
.hero-media, .hero-video, .hero-media img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; z-index: -2; }
.hero::after { content:"";position:absolute;inset:0;z-index:-1;}
.hero-inner { position:relative;width:min(100% - 2 * var(--space), var(--max));margin:0 auto 8vh;}
.hero-inner::before { content:"";position:absolute;z-index:-1;left:50%;width:100vw;transform:translateX(-50%);top:-4rem;bottom:-8vh;pointer-events:none;background:linear-gradient(to top, color-mix(in srgb, var(--ink) 58%, transparent), color-mix(in srgb, var(--ink) 55%, transparent) calc(100% - 4rem), transparent);}
.hero h1 { font-size: var(--fs-display); line-height: 1.05; letter-spacing: -0.01em; margin: 0 0 0.5rem; max-width: 16ch; }
.hero p { max-width:36ch;margin:0 0 1.25rem;color:color-mix(in srgb, white 80%, var(--highlight));}
.section { padding:var(--section-y) 0;}
.section h2 { font-size:var(--fs-h2);line-height:1.1;margin:0 0 1rem;}
.prose { max-width:65ch;}
.prose :where(p, ul, ol) { margin:0 0 1rem;}
.prose h2 { font-size:var(--fs-h2);line-height:1.1;}
.prose h3, .prose h4 { font-size:var(--fs-h3);}
.prose h2, .prose h3, .prose h4 { margin:1.5rem 0 .5rem;}
.split { display:grid;gap:2rem;align-items:center;}
.figure { margin:0;}
.figure figcaption, .before-after figcaption { color:var(--muted);font-size:.9rem;margin-top:.5rem;}
.gallery { display:grid;gap:clamp(10px, 1.5vw, 16px);grid-template-columns:1fr;}
.cards, .tiers { display:grid;gap:clamp(16px, 2vw, 24px);grid-template-columns:1fr;}
.gallery > *, .cards > *, .tiers > * { min-width:0;}
.split img, .figure img, .gallery img, .before-after figure img { border-radius:var(--radius-media);}
.quote { border-left:4px solid var(--decor);margin:0;padding:.25rem 0 .25rem 1.25rem;font-size:clamp(22px, 3.2vw, 32px);font-weight:800;line-height:1.15;}
.quote footer { margin-top:.75rem;color:var(--muted);font-size:var(--fs-body);font-weight:600;}
.quote + .btn, .before-after + .btn { margin-top: 1.5rem; }
@media (min-width:${MD}px) {
  .split { grid-template-columns:1fr 1fr;}
  .split-image-left .split-copy { order:2;}
  .gallery { grid-template-columns:1fr 1fr;}
  .cards, .tiers { grid-template-columns:1fr 1fr;}
  .before-after { grid-template-columns:1fr 1fr;}
  .trust-groups { grid-template-columns:repeat(auto-fit, minmax(16rem, 1fr));align-items:start;}
}
@media (min-width:${LG}px) {
  .gallery { grid-template-columns:1fr 1fr 1fr;}
  .cards, .tiers { grid-template-columns:1fr 1fr 1fr;}
}
.stats { display:grid;gap:1.5rem;grid-template-columns:repeat(auto-fit, minmax(8rem, 1fr));}
.stat-value { display:block;font-size:var(--fs-stat);font-weight:800;font-variant-numeric:tabular-nums;line-height:1.1;}
.stat-label { color:var(--muted);}
.card, .tier, .donate-box, .stats > div { background:var(--surface);border:1px solid var(--line);box-shadow:var(--shadow-card);}
.card, .donate-box { border-radius:var(--radius-card);}
.tier, .stats > div { border-radius:var(--radius-tile);}
.card, .tier { overflow:hidden;}
.stats > div { background:var(--paper);padding:1rem;}
.card-body { padding:16px;}
@media (min-width:${MD}px) {
  .card-body { padding:22px;}
}
.cta-band { background:linear-gradient(180deg, var(--paper), var(--band) 46%, color-mix(in srgb, var(--highlight) 32%, var(--band)));padding:var(--section-y) 0;text-align:center;}
:where(.cta-band).tone-accent, .match-banner.tone-primary, .match-banner.tone-accent { background:linear-gradient(165deg, var(--accent), var(--accent-strong));color:var(--accent-ink);}
:where(.cta-band.tone-accent) a.btn, :where(.cta-open.tone-accent) a.btn, .match-banner.tone-primary a.btn, .match-banner.tone-accent a.btn { background:var(--surface);--btn-hover:var(--surface);color:var(--ink);box-shadow:var(--shadow-raised);}
.faq { display:grid;gap:.75rem;}
.faq details { background:var(--surface);border:1px solid var(--line);border-radius:var(--radius-tile);padding:.85rem 1rem;}
.faq summary { cursor:pointer;font-weight:600;}
.donate { background:linear-gradient(180deg, var(--paper), color-mix(in srgb, var(--highlight) 34%, var(--paper)));padding:var(--section-y) 0;}
.embed { background:var(--band);padding:3.5rem 0;}
.donate-box { padding:1.5rem;min-height:12rem;border:2px solid var(--highlight);}
.embed-frame { width:100%;min-height:20rem;border:0;}
.embed-frame-video { aspect-ratio:16 / 9;height:auto;min-height:0;}
.embed-fallback { margin:0;}
.site-footer { padding:2rem 0 3rem;color:var(--muted);font-size:.9rem;border-top:1px solid var(--line);margin-top:2rem;}
.site-footer a { color:inherit;}
.site-footer nav[aria-label="Legal"] { display:flex;flex-wrap:wrap;gap:.35rem 1rem;}
.footer-social { display:flex;gap:.75rem;flex-wrap:wrap;margin:.75rem 0;}
@media (max-width: ${MD_MAX}px), (prefers-reduced-motion: reduce) {
  .hero-video { display:none;}
}

.lede { color:var(--muted);max-width:38em;margin:0 0 1.25rem;}
.eyebrow { text-transform:uppercase;letter-spacing:.08em;font-size:var(--fs-eyebrow);font-weight:700;color:var(--accent-strong);margin:0 0 .5rem;}
.tier-give { display:flex;flex-direction:column;height:100%;color:inherit;text-decoration:none;}
.tier-give:hover { box-shadow:inset 0 0 0 2px var(--accent), var(--shadow-selected);}
.tier-give:focus-visible { outline:2px solid var(--ink);outline-offset:3px;box-shadow:inset 0 0 0 2px var(--accent), var(--shadow-selected), 0 0 0 3px var(--paper);}
.tier-body { padding:1rem;}
.tier-amount { font-size: clamp(22px, 5.5vw, 28px); font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; margin: 0 0 0.25rem; }
.tier-frequency { font-size:.85rem;font-weight:600;color:var(--muted);margin:0 0 .5rem;text-transform:capitalize;}
.tier-other { color:var(--muted);margin:1rem 0 0;}
.donate-prefill-hint { margin:0 0 .85rem;padding:.7rem .9rem;border-radius:.4rem;background:var(--band);border:2px solid var(--accent);font-weight:600;}
.donate-prefill-hint[hidden] { display:none;}
.goal-progress { appearance: none; -webkit-appearance: none; width: 100%; height: 12px; border: 0; border-radius: var(--radius-pill); background: var(--band); color: var(--accent); overflow: hidden; }
.goal-progress::-webkit-progress-bar { background: var(--band); border-radius: var(--radius-pill); }
.goal-progress::-webkit-progress-value { background: linear-gradient(90deg, var(--accent), var(--highlight)); border-radius: var(--radius-pill); }
.goal-progress::-moz-progress-bar { background: linear-gradient(90deg, var(--accent), var(--highlight)); border-radius: var(--radius-pill); }
.progress-meta { margin:.75rem 0 0;font-weight:800;}
.progress-match, .progress-date { color:var(--muted);margin:.35rem 0 0;}
.match-banner { background:var(--band);padding:1.25rem 0;}
.match-message { font-size:1.15rem;font-weight:600;margin:0 0 .35rem;}
.match-line, .match-countdown { margin:0 0 .35rem;}
.before-after { display:grid;gap:1rem;margin:1.5rem 0;}
.before-after figure { margin:0;}
.trust-groups { display:grid;gap:2rem;}
.trust-group-label { font-size:.8rem;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:0 0 .75rem;}
.trust-strip{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center;}
.trust-item, .trust-link { display:flex;flex-direction:column;align-items:center;gap:.35rem;text-align:center;text-decoration:none;color:inherit;max-width:9rem;}
.trust-item picture, .trust-item img { max-height:2rem;}
.trust-logo, .trust-item img { filter:grayscale(1);}
.trust-item:hover .trust-logo, .trust-item:hover img, .trust-item:focus-within .trust-logo, .trust-item:focus-within img { filter:none;}
.trust-name { font-size:.9rem;font-weight:600;}
.trust-note { font-size:.8rem;color:var(--muted);}
.trust-badge { max-width:8.5rem;}
.trust-badge iframe { max-width:100%;height:auto;}
`

// Extra rules for optional shell parts. Appended to a page only when that option is used,
// so a page that leaves them at their defaults keeps the theme CSS byte-identical.
export const HEART_CSS = `
.cta-btn:has(.ico-heart) { white-space:nowrap;box-shadow:0 0 0 .3rem color-mix(in srgb, var(--highlight) 70%, transparent);}
.ico-heart { margin-right:.45rem;vertical-align:-2px;flex:none;}
`

export const UTILITY_CSS = `
.util { font-size:.9rem;font-weight:600;color:var(--muted);white-space:nowrap;text-decoration:none;}
.site-header-dark .util { color:var(--paper);}
@media (max-width: ${LG_MAX}px) {
  .site-header-hamburger .util-bar { display: none; }
}
@media (min-width: ${LG}px) {
  .site-header-hamburger .nav-panel .util-drawer { display: none; }
}
`

/** Accent on a highlighted menu item. Appended only when the header menu uses one, so other pages stay byte-identical. */
export const NAV_CTA_CSS = `
.nav > a.nav-cta, .nav > details > summary.nav-cta, .site-header-dark .nav > a.nav-cta, .site-header-dark .nav > details > summary.nav-cta, .nav-hamburger .nav-panel > a.nav-cta, .nav-hamburger .nav-panel > details > summary.nav-cta { color:var(--accent);}
`

/** Search section. Appended only on a page that has one. */
export const SEARCH_CSS = `
.site-search{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:0}
.site-search-label{font-weight:700}
.site-search input{font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:var(--radius-pill);padding:.55rem .9rem;min-width:12rem;flex:1}
.site-search input:focus-visible,.site-search button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.site-results{margin-top:1.25rem}
.site-results h2{font-size:1.25rem}
.site-results a{color:inherit}
.site-results li{margin:.75rem 0}
`

/** Header search box. Appended only when the box is drawn. One copy is hidden at each breakpoint, like the utility link. */
export const SEARCH_CHROME_CSS = `
.site-header .site-search{display:flex;gap:.35rem;align-items:center;margin:0}
.site-header .site-search input,.site-header .site-search button{font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:var(--radius-pill);padding:.35rem .65rem}
.site-header .site-search input{width:8.5rem}
.site-header .site-search button{cursor:pointer}
.site-header .site-search input:focus-visible,.site-header .site-search button:focus-visible{outline:3px solid currentColor;outline-offset:2px}
.site-search .vh{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media (max-width:${LG_MAX}px){.site-header-inner>.site-search-bar{display:none}}
@media (min-width:${LG}px){.nav-panel .site-search-drawer{display:none}}
`

export const BANNER_ACCENT_CSS = `
.banner-accent { background:var(--accent);color:var(--accent-ink);font-size:.85rem;font-weight:700;padding:.45rem var(--space);letter-spacing:.01em;}
.banner-accent a { text-decoration:underline;text-underline-offset:2px;}
`

export const FOOTER_COLUMNS_CSS = `
.site-footer-cols { --f-bg:var(--paper);--f-fg:var(--ink);--f-mut:var(--muted);--f-line:var(--line);margin-top:0;padding:0;border-top:0;background:var(--f-bg);color:var(--f-fg);font-size:.92rem;}
.site-footer-cols.site-footer-dark { --f-bg:linear-gradient(160deg, var(--ink), color-mix(in srgb, var(--ink) 72%, black));--f-fg:var(--paper);--f-mut:color-mix(in srgb, var(--paper) 62%, transparent);--f-line:color-mix(in srgb, var(--paper) 14%, transparent);}
.site-footer-cols::before { content:"";display:block;height:3px;background:linear-gradient(90deg, var(--accent), var(--highlight), var(--accent));}
.site-footer-cols a { color:inherit;}
.ft-wrap { width:min(100% - 2 * var(--space), var(--max));margin:0 auto;padding:3rem 0 1.5rem;}
.ft-grid { display:grid;grid-template-columns:1.4fr 1fr 1fr;gap:2.5rem;}
.ft-logo { display:inline-block;background:var(--surface);border-radius:.6rem;padding:.4rem .8rem;text-decoration:none;color:var(--ink);}
.ft-logo img { display:block;height:2.4rem;}
.ft-tag { font-size:1.25rem;font-weight:700;line-height:1.3;margin:1.1rem 0 .6rem;}
.ft-tag em { display:block;font-style:normal;color:var(--highlight);}
.ft-about { max-width:24rem;color:var(--f-mut);}
.ft-about p { margin:0;}
.ft-col h3 { text-transform:uppercase;letter-spacing:.1em;font-size:.7rem;color:var(--f-mut);margin:0 0 1rem;}
.ft-col address { font-style:normal;display:grid;gap:.45rem;}
.ft-links { display:grid;gap:.65rem;}
.ft-links a { display:inline-flex;align-items:center;gap:.4rem;font-weight:600;text-decoration:none;}
.ft-links a:hover, .ft-links a:focus-visible { text-decoration:underline;}
.ft-social { display:flex;gap:.6rem;margin:1.25rem 0 0;}
.ft-social a { width:2.4rem;height:2.4rem;border-radius:50%;border:1px solid var(--f-line);display:grid;place-items:center;}
.ft-social a:hover { background:color-mix(in srgb, var(--f-fg) 14%, transparent);}
.ft-base { display:flex;justify-content:space-between;gap:1.5rem;flex-wrap:wrap;margin-top:2.5rem;padding-top:1.25rem;border-top:1px solid var(--f-line);font-size:.78rem;color:var(--f-mut);}
.ft-base p { margin:0;}
.ft-legal { display:flex;flex-wrap:wrap;align-items:baseline;justify-content:flex-end;gap:.35rem 1rem;min-width:0;}
.ft-legal nav { display:flex;flex-wrap:wrap;gap:.35rem 1rem;}
@media (max-width:${MD_MAX}px) { .ft-grid { grid-template-columns:1fr;gap:2rem;} .ft-wrap { padding-top:2.25rem;} }
`

/** See-through bar when the page emits .js-over (a leading hero). The bar sticks inside .over-frame, over the hero.
 *  A non-carousel hero keeps a .hero-reserve copy of the closed bar so the photo runs underneath it and the
 *  copy stays at the end of a min(70vh, 36rem) row. No leading hero: the header stays solid and in flow.
 *  Layout does not read --sb-header-h or --strip. /header.js may still set them. */
export const OVER_HERO_CSS = `
header.site-header-over.js-over { position:sticky;top:0;z-index:50;align-self:start;background:linear-gradient(to bottom, color-mix(in srgb, var(--ink) 34%, transparent), color-mix(in srgb, var(--ink) 0%, transparent));border-bottom:0;transition:background-color .25s, box-shadow .25s;}
.site-header-over.js-over.is-solid{background:var(--paper);box-shadow:0 .25rem 1rem color-mix(in srgb, var(--ink) 18%, transparent);}
.site-header-dark.site-header-over.js-over.is-solid{background:var(--ink);}
.site-header-over.js-over:not(.is-solid) .nav a,
.site-header-over.js-over:not(.is-solid) .nav summary,
.site-header-over.js-over:not(.is-solid) .util,
.site-header-over.js-over:not(.is-solid) .nav-hamburger > summary{color:var(--paper);text-shadow:0 1px 2px color-mix(in srgb,var(--ink) 62%,transparent),0 0 12px #0006;}
.site-header-over.js-over:not(.is-solid) .site-title{background:transparent;padding:0;border-radius:0;box-shadow:none;color:var(--paper);text-shadow:0 1px 2px color-mix(in srgb,var(--ink) 50%,transparent);}
.site-header-dark.site-header-over.js-over:not(.is-solid) .site-title { background: transparent;padding:0;border-radius:0;box-shadow:none;color:var(--paper);text-shadow:0 1px 2px color-mix(in srgb,var(--ink) 50%,transparent);}
.site-header-over.js-over:not(.is-solid) .cta-btn{border:2px solid color-mix(in srgb, var(--paper) 90%, transparent);box-shadow:0 4px 14px color-mix(in srgb, var(--ink) 20%, transparent);text-shadow:0 1px 2px #0007;}
.site-header-over.js-over:has(details[open]){position:relative;background:var(--paper);box-shadow:0 6px 20px color-mix(in srgb, var(--ink) 12%, transparent);}
.site-header-dark.site-header-over.js-over:has(details[open]){background:var(--ink);}
.site-header-over.js-over:has(details[open]) .nav > a, .site-header-over.js-over:has(details[open]) .nav > details > summary, .site-header-over.js-over:has(details[open]) .nav-panel a, .site-header-over.js-over:has(details[open]) .nav-panel summary{color:var(--ink);text-shadow:none;}
.site-header-dark.site-header-over.js-over:has(details[open]) .nav > a, .site-header-dark.site-header-over.js-over:has(details[open]) .nav > details > summary{color:var(--paper);}
.site-header-over.js-over:has(details[open]) .nav details[open] > summary, .site-header-over.js-over:has(details[open]) .nav-panel > a.nav-report{color:var(--accent);}
.site-header-over.js-over:has(details[open]) .cta-btn{border-color:transparent;box-shadow:none;text-shadow:none;}
@media (prefers-reduced-motion: reduce){.site-header-over.js-over{transition:none}}
.over-frame { display:grid;}
.over-frame > header.site-header-over.js-over,.over-frame > main { grid-area:1/1;min-width:0;}
.hero-lead { display:grid;grid-template-rows:auto minmax(min(70vh,36rem),auto);min-height:0;}
.hero-lead .hero-inner { grid-row:2;align-self:end;}
.hero-reserve { visibility:hidden;border-bottom:0;grid-row:1;}
@media (min-width:${LG}px){.hero-reserve:not(.site-header-hamburger) .reserve-menu{display:none}}
`

/** Photo tiles beside the links in a mega panel. Appended only when a mega menu actually has tiles. */
export const TILE_CSS = `
.nav-mega-tiles { grid-column:2;grid-row:1;min-width:0;list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(6, minmax(0, 1fr));gap:18px;}
.nav-mega-tiles > li:has(.tile-lg) { grid-column:span 3;min-width:0;}
.nav-mega-tiles > li:has(.tile-sm) { grid-column:span 2;min-width:0;}
.nav-mega-tiles .tile { display:block;color:var(--ink);text-decoration:none;font-weight:700;font-size:15px;line-height:1.3;}
.nav-mega-tiles .tile img { display:block;width:100%;height:auto;aspect-ratio:16/7;object-fit:cover;border-radius:var(--radius-media);margin-bottom:8px;transition:transform .2s;}
.nav-mega-tiles .tile-sm img { aspect-ratio:3/2;}
.nav-mega-tiles .tile:hover img { transform:scale(1.02);}
.nav-mega-tiles .tile:hover { color:var(--accent);}
.nav-mega-tiles .tile-text { padding:1rem;background:var(--band);border-radius:var(--radius-tile);}
.nav-mega-tiles .tile:focus-visible { outline:3px solid var(--accent);outline-offset:2px;}
.site-header-dark .nav-mega-tiles .tile { color:var(--ink);}
.site-header-dark .nav-mega-tiles .tile-text { background:var(--band);color:var(--ink);}
@media (max-width:${LG_MAX}px) {
  .nav-hamburger .nav-mega-tiles { grid-template-columns:1fr 1fr;gap:10px;}
  .nav-hamburger .nav-mega-tiles > li { grid-column:auto;}
  .nav-hamburger .nav-mega-tiles .tile img { aspect-ratio:3/2;border-radius:10px;}
  .nav-hamburger .nav-mega-tiles > li:nth-child(n+5) { display:none;}
}
@media (prefers-reduced-motion: reduce) { .nav-mega-tiles .tile img { transition:none;} }
`

/** Single-clip video hero: the pause button and the film dialog. Appended only when a page has a playing video hero. */
export const HERO_VIDEO_CSS = `
.hero-video-toggle { position:absolute;z-index:2;right:max(1rem, env(safe-area-inset-right));bottom:max(1rem, env(safe-area-inset-bottom));width:48px;height:48px;padding:0;border:1px solid color-mix(in srgb, var(--paper) 30%, transparent);border-radius:50%;background:color-mix(in srgb, var(--ink) 45%, transparent);color:var(--paper);display:grid;place-items:center;cursor:pointer;backdrop-filter:blur(8px);}
.hero-video-toggle[hidden] { display:none;}
.hero-video-toggle:is(:hover, :focus-visible) { background:color-mix(in srgb, var(--ink) 65%, transparent);}
.hero-video-toggle:focus-visible { outline:2px solid var(--paper);outline-offset:3px;}
.hero-video-toggle svg { width:22px;height:22px;display:block;}
.hero-video-toggle .ico-play, .hero-video-toggle[aria-pressed="true"] .ico-pause { display:none;}
.hero-video-toggle[aria-pressed="true"] .ico-play { display:block;}
.hero-actions { display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;}
.btn-film { display:inline-flex;align-items:center;gap:.5rem;background:color-mix(in srgb, var(--ink) 40%, transparent);color:#fff;border:1px solid color-mix(in srgb, #fff 55%, transparent);}
.btn-film:hover { background:color-mix(in srgb, var(--ink) 60%, transparent);}
.btn-film svg { width:18px;height:18px;}
.hero-film-dialog { width:min(100% - 2rem, 960px);max-height:calc(100dvh - 2rem);padding:0;border:0;border-radius:var(--radius, 12px);background:var(--ink);color:var(--paper);}
.hero-film-dialog::backdrop { background:rgb(0 0 0 / .72);}
.hero-film-box { position:relative;padding:3.25rem 1rem 1rem;}
.hero-film-video { display:block;width:100%;aspect-ratio:16 / 9;background:#000;border-radius:8px;}
.hero-film-close { position:absolute;top:.5rem;right:.5rem;width:44px;height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;display:grid;place-items:center;cursor:pointer;}
.hero-film-close:is(:hover, :focus-visible) { background:color-mix(in srgb, var(--paper) 18%, transparent);}
.hero-film-close svg { width:22px;height:22px;}
.hero-film-transcript { margin-top:.75rem;font-size:.95rem;}
.hero-film-transcript summary { cursor:pointer;font-weight:600;}
.hero-film-transcript p { margin:.5rem 0 0;max-width:60em;}
`

/** Carousel stage and controls. Appended only when a hero has two or more slides in a carousel mode. */
export const HERO_CAROUSEL_CSS = `
.hero-carousel .hero-stage { position:absolute;inset:0;touch-action:pan-y;}
.hero-carousel .hero-slide { position:absolute;inset:0;}
.hero-carousel .hero-controls { position:absolute;z-index:2;left:50%;bottom:max(1.1rem, calc(env(safe-area-inset-bottom) + .75rem));transform:translateX(-50%);display:flex;align-items:center;gap:.15rem;padding:.25rem .35rem;max-width:calc(100% - 2 * var(--space));border-radius:var(--radius-pill);background:color-mix(in srgb, var(--ink) 38%, transparent);border:1px solid color-mix(in srgb, var(--paper) 22%, transparent);backdrop-filter:blur(10px);}
.hero-carousel :is(.hero-prev, .hero-next, .hero-pause) { width: 48px; height: 48px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--paper); display: grid; place-items: center; cursor: pointer; transition: background-color 0.15s; }
.hero-carousel :is(.hero-prev, .hero-next, .hero-pause):is(:hover, :focus-visible) { background:color-mix(in srgb, var(--paper) 20%, transparent);}
.hero-carousel .hero-controls button:focus-visible { outline:2px solid var(--ink);outline-offset:3px;box-shadow:0 0 0 3px var(--paper);}
.hero-carousel .hero-controls svg { width:24px;height:24px;display:block;}
.hero-carousel .hero-pause .ico-play { display:none;}
.hero-carousel .hero-pause[aria-pressed="true"] .ico-pause { display:none;}
.hero-carousel .hero-pause[aria-pressed="true"] .ico-play { display:block;}
.hero-carousel .hero-dot { position: relative; width: 44px; min-height: 44px; padding: 0; border: 0; background: transparent; color: var(--paper); cursor: pointer; }
.hero-carousel .hero-dot::after { content:"";position:absolute;left:50%;top:50%;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;background:color-mix(in srgb, var(--paper) 55%, transparent);transition:transform .2s, background-color .2s;}
.hero-carousel .hero-dot[aria-current="true"]::after { background:var(--paper);transform:scale(1.45);}
.hero-carousel .hero-sr, .hero-carousel .hero-live { position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;clip:rect(0, 0, 0, 0);white-space:nowrap;}
.hero-carousel [hidden] { display:none;}
@media (max-width:${MD_MAX}px) {
  .hero-carousel .hero-controls { gap:0;padding:.15rem .2rem;}
  .hero-carousel :is(.hero-prev, .hero-next, .hero-pause) { width:44px;height:44px;}
  .hero-carousel .hero-dot { width:24px;min-width:24px;min-height:24px;}
}
@media (prefers-reduced-motion: reduce) { .hero-carousel :is(.hero-prev, .hero-next, .hero-pause), .hero-carousel .hero-dot::after { transition: none; } }
`

/** Match thermometer card. Appended only when a page has a MatchThermometer block. No animation. */
export const THERMOMETER_CSS = `
.th { display:grid;gap:20px;padding:20px;grid-template-areas:"hd" "gauge" "info";background:#fff;border:1px solid var(--line);border-radius:var(--radius-card);box-shadow:var(--shadow-card);}
.th-hd { grid-area:hd;}
.th-gauge { grid-area:gauge;display:flex;flex-direction:column;align-items:center;min-width:0;}
.th-info { grid-area:info;min-width:0;}
.th-chip { display:inline-flex;align-items:center;gap:8px;max-width:100%;background:color-mix(in srgb, var(--highlight) 28%, white);border:1px solid color-mix(in srgb, var(--highlight) 70%, white);border-radius:var(--radius-pill);padding:5px 12px;font-size:14px;font-weight:700;line-height:1.35;}
.th-dot { width:9px;height:9px;border-radius:50%;background:var(--accent);flex:none;}
.th-big { margin:10px 0 0;font-size:var(--fs-big);font-weight:900;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums;}
.th-bigl { margin:6px 0 0;color:var(--muted);font-size:15px;}
.th-bigl b { color:var(--ink);}
.th-tubewrap { width:100%;}
.th-tube { display:block;width:150px;height:auto;margin-inline:auto;overflow:visible;}
.th-tube text { font-family:system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;font-size:13px;font-weight:700;fill:var(--muted);stroke:none;}
.th-badge-text { fill:#fff;font-size:14px;font-weight:800;}
.th-glass { fill:#fff;stroke:var(--line);stroke-width:3;}
.th-mercury { fill:var(--accent);}
.th-shine { fill:#fff;opacity:.25;}
.th-stripe-a { fill:var(--highlight);}
.th-stripe-b { fill:color-mix(in srgb, var(--highlight) 62%, white);}
.th-ticks { stroke:color-mix(in srgb, var(--line) 55%, var(--muted));stroke-width:2;fill:none;}
.th-badge-bg { fill:var(--ink);}
.th-legend { list-style:none;margin:10px 0 0;padding:0;display:flex;justify-content:center;gap:16px;font-size:14px;font-weight:600;color:var(--muted);}
.th-swatch { display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:6px;vertical-align:-1px;}
.th-swatch-d { background:var(--accent);}
.th-swatch-m { background:var(--highlight);}
.th-stats { display:grid;grid-template-columns:repeat(3, minmax(0, 1fr));gap:10px;margin:0 0 18px;}
.th-stats div { background:var(--paper);border:1px solid var(--line);border-radius:var(--radius-tile);padding:10px 12px;}
.th-stats dt { font-size:13px;font-weight:700;color:var(--muted);}
.th-stats dd { margin:2px 0 0;font-size:var(--fs-stat);font-weight:900;font-variant-numeric:tabular-nums;letter-spacing:-.02em;}
.th-mf-h { display:flex;justify-content:space-between;gap:12px;align-items:baseline;font-size:14px;color:var(--muted);margin:0 0 6px;}
.th-mf-h b { color:var(--ink);}
.th-mf-bar { appearance:none;-webkit-appearance:none;display:block;width:100%;height:10px;border:0;border-radius:99px;background:var(--line);color:var(--highlight);overflow:hidden;margin:0 0 18px;}
.th-mf-bar::-webkit-progress-bar { background:var(--line);border-radius:99px;}
.th-mf-bar::-webkit-progress-value { background:var(--highlight);border-radius:99px;}
.th-mf-bar::-moz-progress-bar { background:var(--highlight);border-radius:99px;}
.th-cd-h { margin:0 0 8px;font-weight:800;}
.th-cd { display:flex;gap:8px;}
.th-cd div { background:var(--ink);color:#fff;border-radius:12px;min-width:62px;padding:8px 6px;text-align:center;}
.th-cd b { display:block;font-size:26px;font-weight:900;line-height:1.1;font-variant-numeric:tabular-nums;}
.th-cd span { display:block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;opacity:.8;}
.th-ended { margin:0 0 8px;font-weight:700;}
.th-when { font-size:13px;color:var(--muted);margin:8px 0 18px;}
.th .btn { width:100%;min-height:60px;font-size:19px;}
.th-note { text-align:center;font-size:14px;color:var(--muted);margin:10px 0 0;}
.th-bar { display:none;width:100%;position:relative;}
.th-bar-svg { display:block;width:100%;height:auto;overflow:visible;}
.th-bar-svg text { font-family:system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;font-size:14px;font-weight:800;fill:#fff;}
.th-scale { display:grid;grid-template-columns:repeat(4, 1fr);text-align:right;font-size:13px;font-weight:700;color:var(--muted);margin-top:6px;}
@media (min-width:${MD}px) {
.th { grid-template-columns:200px 1fr;grid-template-areas:"gauge hd" "gauge info";align-items:start;padding:28px 32px;gap:8px 36px;}
}
@media (max-width:${MD_MAX}px) {
.th-tubewrap { display:none;}
.th-bar { display:block;}
.th-gauge { align-items:stretch;}
.th-legend { justify-content:flex-start;}
.th-cd div { min-width:0;flex:1;}
.th-stats { gap:8px;}
.th-stats div { padding:10px 6px;}
.th-stats dd { font-size:clamp(15px, 4.4vw, 22px);white-space:nowrap;}
}
`

/** Gift picker card. Appended only when an ImpactTiers block uses layout picker. No script. */
const PICKER_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8]
function pickerWhen(pseudo: string, tail: string): string {
  return PICKER_SLOTS.map((n) => `.ga input:nth-of-type(${n}):${pseudo}~${tail}(${n})`).join(', ')
}

export const PICKER_CSS = `
.ga { position:relative;display:grid;gap:18px;padding:16px;grid-template-columns:1fr;grid-template-areas:"stage" "list" "foot";background:#fff;border:1px solid var(--line);border-radius:var(--radius-card);box-shadow:var(--shadow-card);}
.ga-stage { grid-area:stage;min-width:0;}
.ga-list { grid-area:list;display:grid;gap:10px;min-width:0;}
.ga-foot { grid-area:foot;display:flex;flex-direction:column;align-items:flex-start;gap:10px;min-width:0;}
.ga-sr { position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
.ga-f { display:none;margin:0;position:relative;border-radius:var(--radius-tile);overflow:hidden;background:var(--paper);}
.ga-f img { display:block;width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;}
.ga-f figcaption { position:absolute;left:0;right:0;bottom:0;margin:0;padding:48px 18px 16px;background:linear-gradient(to top, color-mix(in srgb, var(--ink) 82%, transparent), transparent);color:#fff;font-weight:600;font-size:16px;line-height:1.35;}
.ga-f figcaption b { display:block;font-size:34px;font-weight:900;line-height:1;margin:0 0 4px;}
.ga-l { display:flex;align-items:center;gap:14px;min-height:64px;padding:10px 16px;border:2px solid var(--line);border-radius:var(--radius-tile);cursor:pointer;background:#fff;transition:border-color .15s, background-color .15s;}
.ga-l b { font-size:22px;font-weight:900;min-width:58px;flex:none;font-variant-numeric:tabular-nums;}
.ga-l span { font-weight:600;font-size:15px;line-height:1.3;}
.ga-l:hover { border-color:var(--decor);}
.ga .ga-give { display:none;height:auto;flex-direction:row;color:var(--accent-ink);text-decoration:none;min-height:52px;padding:0 26px;}
.ga .ga-give:hover { box-shadow:none;}
.ga .tier-other { margin:0;color:var(--muted);font-size:15px;text-underline-offset:3px;}
${pickerWhen('checked', '.ga-stage .ga-f:nth-of-type')} { display:block;}
${pickerWhen('checked', '.ga-foot .ga-give:nth-of-type')} { display:inline-flex;}
${pickerWhen('checked', '.ga-list .ga-l:nth-of-type')} { border-color:var(--accent);background:color-mix(in srgb, var(--highlight) 55%, #fff);box-shadow:var(--shadow-selected);}
${pickerWhen('focus-visible', '.ga-list .ga-l:nth-of-type')} { outline:3px solid var(--ink);outline-offset:2px;}
@media (min-width:${MD}px) {
.ga { grid-template-columns:minmax(0, 1fr) minmax(0, 1.15fr);grid-template-areas:"list stage" "foot stage";padding:22px;gap:22px;align-items:start;}
.ga-foot { flex-direction:row;align-items:center;flex-wrap:wrap;gap:12px 16px;}
}
@media (prefers-reduced-motion: reduce) {
.ga-l { transition:none;}
}
`



/** White or warm section fill. Appended only when a block sets background to card or warm, after the theme so it wins over .donate. */
export const RHYTHM_CSS = `
.bg-card{background:#fff}
.bg-warm{background:linear-gradient(180deg, var(--paper), var(--band) 46%, color-mix(in srgb, var(--highlight) 32%, var(--band)))}
`

/** Button group: a row of the existing button styles that stacks on a narrow screen. Appended only when a page has a ButtonGroup. */
export const BUTTON_ROW_CSS = `
.btn-row{display:flex;flex-wrap:wrap;gap:.75rem;margin:0;padding:0;list-style:none}
@media (max-width:${SM_MAX}px){
.btn-row{flex-direction:column}
}
`

/** Body-size quotation inside prose. Appended only when a page or the footer stores a rich-text quote. The Quote section keeps .quote. */
export const PROSE_QUOTE_CSS = `
.prose blockquote{margin:0 0 1rem;padding-left:1rem;border-left:3px solid var(--decor)}
.prose blockquote p{margin:0}
.prose blockquote p+p{margin-top:.75rem}
`

/** Contact details block: the address (not italic) and the opening-hours table. Appended only when a page has a ContactDetails block. */
export const CONTACT_CSS = `
.contact{display:grid;gap:1.5rem}
.contact address{font-style:normal;display:grid;gap:.25rem}
table.hours{width:100%;max-width:28rem;border-collapse:collapse}
table.hours caption{padding-bottom:.5rem;text-align:left;font-weight:800}
table.hours th,table.hours td{padding:.4rem 0;border-bottom:1px solid var(--line);text-align:left}
table.hours th{padding-right:1.5rem;font-weight:600}
`

/** Logo links sit on the picture, so they keep the text colour and have no underline. Appended only when a page has a LogoCloud. */
export const LOGO_CLOUD_CSS = `
.logo-cloud a{color:inherit;text-decoration:none}
`

/** Static donation form picture. Appended only when a page has a DonationEmbed. Hidden once the provider script loads. */
export const DONATE_PREVIEW_CSS = `
.is-provider .donate-preview{display:none}
.donate:has(.donate-preview){text-align:center;padding-block:5rem}
.donate h2{font-size:2.4rem}
.donate-box:has(.donate-preview){max-width:26rem;margin:0 auto;background:#fff}
.donate-preview{display:grid;gap:12px}
.dp-tabs,.dp-chips{display:grid;gap:8px}
.dp-tabs{grid-template-columns:1fr 1fr}
.dp-chips{grid-template-columns:repeat(4,1fr)}
.dp-tab,.dp-chip,.dp-amount,.dp-other{border:2px solid var(--line);border-radius:10px;font-weight:800;padding:.5rem .2rem}
.dp-tab,.dp-chip.is-on,.dp-amount{color:var(--accent);border-color:var(--accent)}
.dp-amount{margin:0;border-color:var(--highlight);font-size:3rem;line-height:1}
.dp-tab.is-on,.donate-preview button{background:var(--accent);color:var(--accent-ink)}
.dp-other,.dp-total{display:flex;justify-content:space-between;margin:0}
.donate-preview button{width:100%;min-height:52px;border:0;border-radius:99px;font-weight:800;opacity:1}
`

/** Build public CSS from a brand pack, keeping the default rules and swapping tokens, fonts and shape.
 *  Fonts go into --font-body and --font-heading. With no heading font, --font-heading is var(--font-body).
 *  Replaces the whole :root block, including --highlight and the derived variables.
 *  Heading and framed-photo rules are appended only when those shape fields are not today's values. */
export function themeCssFromTokens(tokens: ThemeTokens, fonts?: ThemeFonts, shape?: BrandShape): string {
  let css = hostedFontFaceCss(fonts?.hosted) + THEME_CSS.replace(/:root \{[^}]+\}/, () => rootBlock(tokens, shape, fonts))
  const extra = shapeRules(shape)
  if (extra) css += (css.endsWith('\n') ? '' : '\n') + extra
  return css
}

const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** A chosen logo-pill colour, or null when the token chip should stay. `#fff` and `#ffffff` count as white. */
export function logoPillColour(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!HEX.test(trimmed)) return null
  const lower = trimmed.toLowerCase()
  if (lower === '#fff' || lower === '#ffffff') return null
  return trimmed
}

/** Rules appended after option CSS. Highlight and ink already flow through var() in the option sheets. A logo pill is appended only when `logoPill` is a non-white colour and that option is on. */
export function brandChromeCss(
  tokens:{ logoPill?:string | null } | null | undefined,
  opts:{ columns:boolean;overHero:boolean },
):string {
  if (!tokens) return ''
  const parts: string[] = []
  const pill = logoPillColour(tokens.logoPill)
  if (opts.columns && pill) parts.push(`.ft-logo { background: ${pill}; }`)
  if (opts.overHero && pill) parts.push(`.site-header-over.js-over:not(.is-solid) .site-title { background: ${pill}; padding:.3rem .9rem; border-radius:var(--radius-pill); box-shadow:var(--shadow-card); color:var(--ink); text-shadow:none; }`)
  return parts.length ? `\n${parts.join('\n')}\n` : ''
}

/** Vertical space for a Divider or a Spacer. small is `--space`, medium is twice that, large is `--section-y`. */
export const SECTION_SPACES = ['small', 'medium', 'large'] as const

/** Divider and Spacer. One custom property, three steps of the theme scale. Appended when a page has either.
 *  A Columns section reuses `.sp-s`, `.sp-m` and `.sp-l` for its gap, so the sheet is appended then too. */
export const SPACE_CSS = `
.sp-s{--sk-gap:var(--space)}
.sp-m{--sk-gap:calc(var(--space) * 2)}
.sp-l{--sk-gap:var(--section-y)}
.divider{padding-block:var(--sk-gap)}
.spacer{height:var(--sk-gap)}
.divider hr{border:0;border-top:1px solid var(--line);height:0;margin:0}
`

/** Hero composition. `cover` is today's full-bleed photo. The sheet below is emitted only for `split` and `text`. */
export const HERO_LAYOUTS = ['cover', 'split', 'text'] as const
export type HeroLayout = (typeof HERO_LAYOUTS)[number]

/** Split (text beside the photo) and text (no photo) heroes, including their tone bands.
 *  Appended only when a page uses one, so a cover hero stays byte-identical.
 *  On a wide screen the split copy starts at the page column, as a bleed TextAndImage does.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the layout class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector. */
export const HERO_LAYOUT_CSS = `
.hero-open{color:var(--ink);background:var(--paper)}
.hero-band{background:var(--band)}
.hero-accent{background:var(--accent);color:var(--accent-ink)}
.hero-split{display:grid}
:where(.hero-open) .hero-copy{min-width:0;padding:clamp(2.5rem,7vw,5rem) var(--space);max-width:40rem}
:where(.hero-split) .hero-copy{align-self:center}
:where(.hero-text) .hero-copy{width:min(100% - 2 * var(--space),46rem);max-width:none;margin-inline:auto;padding-block:clamp(3.5rem,10vw,6.5rem)}
:where(.hero-open) h1{font-size:var(--fs-display);line-height:1.05;letter-spacing:-.01em;margin:0 0 .5rem;max-width:18ch}
:where(.hero-accent) .eyebrow,:where(.hero-accent) .lede{color:inherit}
.hero-actions{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center}
:where(.hero-open) .hero-actions{margin-top:.25rem}
.hero-btn{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;padding:.75rem 1.65rem;border-radius:var(--radius-pill);min-height:48px;font-weight:800;line-height:1.2;background:var(--accent);color:var(--accent-ink);border:0}
.hero-btn-secondary{background:var(--surface);color:var(--ink);border:2px solid var(--line)}
:where(.hero-btn):hover{background:var(--accent-strong)}
:where(.hero-btn-secondary):hover{background:var(--surface)}
:where(.hero-btn):focus-visible{outline:2px solid var(--ink);outline-offset:3px;box-shadow:0 0 0 3px var(--paper)}
:where(.hero-accent) .hero-btn{background:var(--surface);color:var(--ink);box-shadow:var(--shadow-raised)}
:where(.hero-accent) .hero-btn-secondary{background:transparent;color:inherit;border-color:currentColor;box-shadow:none}
:where(.hero-accent) :where(.hero-btn):hover{background:var(--paper)}
:where(.hero-accent) :where(.hero-btn-secondary):hover{background:transparent}
:where(.hero-split) picture{display:block;min-height:12rem;background:var(--band)}
:where(.hero-split) img{display:block;width:100%;height:auto;object-fit:cover;aspect-ratio:16/9}
:where(.hero-open).hero-short{min-height:min(46vh,26rem)}
:where(.hero-open).hero-medium{min-height:min(68vh,36rem)}
:where(.hero-open).hero-tall{min-height:min(90vh,54rem)}
:where(.hero-open).hero-full{min-height:100vh;min-height:100svh}
@media (min-width:${MD}px){
  .hero-split{grid-template-columns:1fr 1fr;min-height:min(70vh,36rem)}
  :where(.hero-split) .hero-copy{max-width:none;padding-inline:max(var(--space),calc((100vw - var(--max)) / 2)) clamp(2rem,4vw,4rem)}
  :where(.hero-split) picture{height:100%;min-height:100%}
  :where(.hero-split) img{height:100%;aspect-ratio:auto}
}
@media (max-width:${MD_MAX}px){
  :where(.hero-open).hero-short{min-height:min(40svh,20rem)}
  :where(.hero-open).hero-medium{min-height:min(56svh,26rem)}
  :where(.hero-open).hero-tall{min-height:min(82svh,38rem)}
}
@media (max-width:${SM_MAX}px){
  :where(.hero-open) .hero-actions{flex-direction:column;align-items:stretch}
  :where(.hero-open) .hero-btn{width:100%}
}
`

/** Cover extras. Emitted only when a cover hero has an eyebrow or a second button, so a cover with neither stays byte-identical.
 *  The eyebrow colour is the shell rule `.hero p` (and a theme's `.hero p`), which is already light on the scrim. This sheet only tightens that gap.
 *  `.hero-ghost` is an outline on the scrim. `--btn-hover` keeps the hover from turning accent, because `.btn:hover` reads that variable.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps `.hero` in :where(). No comma inside :where(). */
export const HERO_COVER_CSS = `
.hero-actions{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center}
.hero-ghost{background:transparent;color:var(--paper);border:2px solid color-mix(in srgb,var(--paper) 72%,transparent);--btn-hover:color-mix(in srgb,var(--paper) 16%,transparent)}
:where(.hero) p.eyebrow{margin:0 0 .5rem}
@media (max-width:${MD_MAX}px){
  :where(.hero) .hero-actions{flex-direction:column;align-items:stretch}
  :where(.hero) :where(.hero-actions) .btn{width:100%}
}
`

/** Column counts, card treatments, media ratios and a text link. Emitted only when a section on the page uses one.
 *  Selectors stay at (0, 1, 1) or below. No comma inside :where(), so the canvas scoper can prefix each selector. */
export const SK_PRIMITIVES_CSS = `
@media (min-width:${MD}px){
.sk-c2,.sk-c4{grid-template-columns:1fr 1fr}
}
@media (min-width:${LG}px){
.sk-c4{grid-template-columns:repeat(4,minmax(0,1fr))}
}
.sk-flat{background:transparent;border:0;box-shadow:none}
.sk-bare{background:transparent;border:0;box-shadow:none;border-radius:0}
.sk-fill{background:var(--surface)}
.sk-r1{display:block;aspect-ratio:1;overflow:hidden;object-fit:cover}
.sk-r43{display:block;aspect-ratio:4/3;overflow:hidden;border-radius:var(--radius-media);object-fit:cover}
.sk-r1 img,.sk-r43 img{width:100%;height:100%;object-fit:cover}
.sk-avatar{width:4.5rem;aspect-ratio:1;border-radius:50%;object-fit:cover}
.sk-list{grid-template-columns:1fr;gap:0}
.sk-rules{border-bottom:1px solid var(--line)}
.sk-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:.35rem 1rem}
.sk-center{text-align:center}
.btn-link{display:inline-flex;align-items:center;min-height:44px;padding:0;background:transparent;color:var(--accent-strong);font-weight:700;text-decoration:underline;text-underline-offset:.18em;box-shadow:none}
:where(.btn-link):hover{color:var(--accent)}
:where(.btn-link):focus-visible{outline:3px solid var(--ink);outline-offset:3px}
`

/** CardGrid layout. `cards` is today's boxed grid. The sheet below is emitted only for plain, overlay, rows, or a label. */
export const CARD_LAYOUTS = ['cards', 'plain', 'overlay', 'rows'] as const
export type CardLayout = (typeof CARD_LAYOUTS)[number]
export const CARD_COLUMNS = ['2', '3', '4'] as const
export const TESTIMONIAL_LAYOUTS = ['cards', 'feature', 'strip'] as const

/** Plain, overlay and rows, plus the card label. Appended only when a CardGrid uses one.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the layout class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector.
 *  The only literal colour is #fff, and only on text that sits on the overlay scrim. */
export const CARD_LAYOUT_CSS = `
:where(.cards-plain) .card-body{padding-inline:0}
:where(.cards-plain) .card img{border-radius:var(--radius-media)}
:where(.cards-overlay) .card{position:relative;display:flex;flex-direction:column;justify-content:flex-end;min-height:18rem;color:#fff}
:where(.cards-overlay) .card picture{position:absolute;inset:0;aspect-ratio:auto}
:where(.cards-overlay) .card img{width:100%;height:100%;object-fit:cover}
:where(.cards-overlay) .card-body{position:relative;z-index:1;padding-top:5.5rem;background:linear-gradient(to top, color-mix(in srgb, var(--ink) 82%, transparent) 0%, color-mix(in srgb, var(--ink) 75%, transparent) 68%, transparent 100%)}
:where(.cards-overlay) .card-body p{color:#fff}
:where(.cards-overlay) .btn-link{color:#fff}
:where(.cards-overlay) :where(.btn-link):focus-visible{outline-color:#fff}
:where(.cards-rows) .card{display:grid;gap:1rem;align-items:center;padding-block:1rem}
:where(.cards-rows) .card-body{padding:0}
:where(.cards-rows) h3{margin:0}
:where(.cards-rows) picture.sk-r43{aspect-ratio:4/3;border-radius:var(--radius-media)}
@media (min-width:${MD}px){
:where(.cards-rows) .cards-row-photo{grid-template-columns:11rem minmax(0,1fr)}
}
.card-label{margin:0 0 .4rem}
`

/** Team composition. `grid` is the boxed portrait grid. The sheet below is emitted whenever a page has a Team. */
export const TEAM_LAYOUTS = ['grid', 'list', 'names'] as const
export type TeamLayout = (typeof TEAM_LAYOUTS)[number]

/** Grid, list and names. Appended only when a page has a Team.
 *  Square photos, round portraits and the single column are the sk-r1, sk-avatar and sk-list primitives.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the layout class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector. Tokens only. */
export const TEAM_CSS = `
:where(.team) h3{margin:0 0 .15rem;font-size:clamp(20px,2.2vw,24px)}
:where(.team) .eyebrow{margin:0 0 .4rem}
:where(.team) .team-bio{margin:0;color:var(--muted)}
:where(.team) .btn,:where(.team) .btn-link{margin-top:.75rem}
.team{list-style:none;margin:0;padding:0}
:where(.team-list) .team-row{display:grid;gap:1rem;align-items:center;padding-block:1rem}
:where(.team-list) .card-body{padding:0}
:where(.team-list) .team-row-photo{grid-template-columns:4.5rem minmax(0,1fr)}
:where(.team-list) .sk-avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%}
.team-names{list-style:none;margin:0;padding:0;display:grid;gap:.75rem 2rem}
:where(.team-names) li{margin:0}
.team-name{margin:0;font-weight:800}
.team-role{margin:0;color:var(--muted)}
@media (min-width:${MD}px){
.team-names{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`

/** Quotes in a grid, one large quote, or a wrapping row. Appended only when a page has Testimonials.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the variant class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector.
 *  Tokens only. A photo uses the shared .sk-avatar primitive. */
export const TESTIMONIALS_CSS = `
.quotes{list-style:none;margin:0;padding:0}
:where(.quotes) figure{display:flex;flex-direction:column;gap:1rem;height:100%;margin:0;padding:1.25rem}
:where(.quotes) blockquote{margin:0;font-size:1.05em;line-height:1.45}
:where(.quotes) :where(blockquote) p{margin:0}
:where(.quotes) figcaption{display:flex;flex-direction:column;gap:.15rem;margin-top:auto;color:var(--muted);font-size:.9em}
.quote-name{font-weight:700;color:var(--ink)}
.quotes-feature{grid-template-columns:1fr}
:where(.quotes-feature) .card{max-width:40rem;margin-inline:auto}
:where(.quotes-feature) blockquote{font-size:clamp(1.35rem,2.6vw,1.85rem);font-weight:700;line-height:1.25}
.quotes-strip{display:flex;flex-wrap:wrap;gap:clamp(16px,2vw,24px)}
:where(.quotes-strip) .card{flex:1 1 16rem;max-width:22rem}
`

type Rgb = [number, number, number]

const HEX_COLOUR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

function parseHex(value: string): Rgb | null {
  const trimmed = value.trim()
  if (!HEX_COLOUR.test(trimmed)) return null
  const raw = trimmed.slice(1)
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw
  const n = Number.parseInt(full, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function hexOf(colour: Rgb): string {
  return '#' + colour.map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')).join('')
}

function mixRgb(from: Rgb, to: Rgb, toward: number): Rgb {
  return [
    from[0] * (1 - toward) + to[0] * toward,
    from[1] * (1 - toward) + to[1] * toward,
    from[2] * (1 - toward) + to[2] * toward,
  ]
}

/** 0 when `colour` is ink, 1 when it is paper. Off the line, the nearest point. Clamped. */
function placeBetween(colour: Rgb, ink: Rgb, paper: Rgb): number {
  let span = 0
  let dot = 0
  for (let i = 0; i < 3; i++) {
    const delta = paper[i]! - ink[i]!
    span += delta * delta
    dot += (colour[i]! - ink[i]!) * delta
  }
  if (span === 0) return 0
  return Math.min(1, Math.max(0, dot / span))
}

export type DarkSectionPalette = {
  ink: string
  paper: string
  muted: string
  line: string
  surface: string
  band: string
}

/**
 * The six colours `.bg-dark` writes. Ink and paper trade places, so body text keeps the pair
 * the brand checker already tests. Muted, line and band trade the same way: each colour's place
 * between ink and paper is flipped, so the brand's own palette comes through. Surface sits halfway
 * from the dark background to that flipped line, so the border stays a lighter hairline on the card.
 * Every value is a 6-digit hex, so the sheet is the same size for every brand.
 */
export function darkSectionPalette(tokens: { ink: string; paper: string; muted: string; line: string; band: string }): DarkSectionPalette | null {
  const ink = parseHex(tokens.ink)
  const paper = parseHex(tokens.paper)
  const muted = parseHex(tokens.muted)
  const line = parseHex(tokens.line)
  const band = parseHex(tokens.band)
  if (!ink || !paper || !muted || !line || !band) return null
  const flip = (colour: Rgb) => mixRgb(paper, ink, placeBetween(colour, ink, paper))
  const lineLift = 1 - placeBetween(line, ink, paper)
  return {
    ink: hexOf(paper),
    paper: hexOf(ink),
    muted: hexOf(flip(muted)),
    line: hexOf(flip(line)),
    surface: hexOf(mixRgb(ink, paper, lineLift / 2)),
    band: hexOf(flip(band)),
  }
}

/** Variable swap for a dark section, from the brand's literal colours. Empty when a colour is not hex.
 *  Appended only when a section uses `background: dark`, after the theme layer, with the other variant sheets.
 *  Selectors stay at (0, 1, 0) or below. A descendant wraps `.bg-dark` in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector.
 *  Links inherit the text colour. `.btn` keeps the accent and its ink; a secondary button uses the swapped surface. */
export function darkSectionCss(tokens: { ink: string; paper: string; muted: string; line: string; band: string } | null | undefined): string {
  if (!tokens) return ''
  const palette = darkSectionPalette(tokens)
  if (!palette) return ''
  return `
.bg-dark{--ink:${palette.ink};--paper:${palette.paper};--muted:${palette.muted};--line:${palette.line};--surface:${palette.surface};--band:${palette.band};color:var(--ink);background:var(--paper)}
:where(.bg-dark) a{color:inherit}
:where(.bg-dark) .btn{background:var(--accent);color:var(--accent-ink)}
`
}

/** Numbers layout. `boxes` is today's tiles. The sheet below is emitted only for plain and band. */
export const STATS_LAYOUTS = ['boxes', 'plain', 'band'] as const
export type StatsLayout = (typeof STATS_LAYOUTS)[number]

/** Plain (large ruled numbers, no tiles) and band (accent with accent ink).
 *  Appended only when a Stats section uses one, so boxed numbers stay byte-identical.
 *  Both layouts take stats-open, and the shared rules are written once against it.
 *  The rule colour is --stats-rule. Band overrides it. The narrow-screen block is written once.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the layout class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector.
 *  .sk-flat and .sk-bare are (0, 1, 0) and lose to .stats > div (0, 1, 1), so they cannot clear the tiles. */
export const STATS_LAYOUT_CSS = `
.stats-open{text-align:center;--stats-rule:var(--line)}
.stats-band{background:var(--accent);color:var(--accent-ink);--stats-rule:color-mix(in srgb, var(--accent-ink) 40%, transparent)}
:where(.stats-open) .stats{gap:0}
:where(.stats-open) .stats > div{background:transparent;border:0;box-shadow:none;border-radius:0;padding:1.15rem .65rem;min-width:0}
:where(.stats-open) .stat-value{font-size:clamp(2rem,6vw,4rem);font-weight:700;line-height:1;letter-spacing:-.02em;overflow-wrap:anywhere}
:where(.stats-open) .stat-label{display:block;max-width:16ch;margin:.35rem auto 0;line-height:1.35}
:where(.stats-band) .stat-value,:where(.stats-band) .stat-label{color:inherit}
:where(.stats-open) div.stats-rule{border-left:1px solid var(--stats-rule)}
@media (max-width:${MD_MAX}px){
:where(.stats-open) .stats{grid-template-columns:1fr}
:where(.stats-open) div.stats-rule{border-left:0;border-top:1px solid var(--stats-rule)}
}
`

/** Timeline layout. `steps` is the numbered default. The sheet below is emitted for every Timeline. */
export const TIMELINE_LAYOUTS = ['steps', 'milestones', 'agenda'] as const
export type TimelineLayout = (typeof TIMELINE_LAYOUTS)[number]

/** Numbered steps, a milestones line, and agenda rows.
 *  Appended only when a page has a Timeline.
 *  Steps and milestones share timeline-line. The mark size is --tl-mark.
 *  Milestones overrides it. Steps has no rule of its own.
 *  Agenda reuses .sk-list, .sk-rules, .sk-head and .btn-link, so this sheet does not redraw them.
 *  The step number is markup, not a counter. No ::before.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the layout class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector. */
export const TIMELINE_CSS = `
.timeline{list-style:none;margin:0;padding:0;display:grid}
.timeline-line{--tl-mark:2.75rem}
.timeline-milestones{--tl-mark:.75rem}
:where(.timeline) > li{display:grid;gap:.4rem}
:where(.timeline-line) :where(.timeline) > li{position:relative;margin-left:calc(var(--tl-mark) / 2);padding:0 0 1.5rem calc(var(--tl-mark) / 2 + 1rem);border-left:2px solid var(--line)}
:where(.timeline-line) :where(.timeline) > li:last-child{padding-bottom:0;border-left-color:transparent}
.timeline-mark{position:absolute;left:calc(var(--tl-mark) / -2 - 1px);top:0;display:grid;place-items:center;width:var(--tl-mark);height:var(--tl-mark);border-radius:var(--radius-pill);background:var(--accent);color:var(--accent-ink);font-size:1rem;font-weight:700;line-height:1;box-shadow:0 0 0 .2rem var(--paper)}
:where(.timeline) h3{margin:0;min-width:0;overflow-wrap:anywhere;font-size:var(--fs-h3);line-height:1.2}
:where(.timeline) p{margin:0;max-width:62ch;color:var(--muted)}
:where(.timeline-agenda) :where(.timeline) > li{padding-block:.9rem}
:where(.timeline) .btn-link{justify-self:start}
`

/** Call to action layout. `band` is today's centred gradient. The sheet below is emitted only for split and panel. */
export const CTA_LAYOUTS = ['band', 'split', 'panel'] as const
export type CtaLayout = (typeof CTA_LAYOUTS)[number]

/** Split (the heading beside the button) and panel (an inset card).
 *  Appended only when a Call to action uses one, so a centred band stays on .cta-band alone.
 *  Both layouts take cta-open. The grid, the type and the panel card are written once against it.
 *  Accent ink and the accent button are the band's rules. :where(.cta-open.tone-accent) a.btn is in that
 *  same rule, so this sheet does not restate them. That rule also sets --btn-hover to the surface.
 *  .btn:hover stays at (0, 2, 0) and reads --btn-hover, so the accent button keeps the surface colour
 *  and every other button still darkens. The band's fill is a gradient; split and panel stay flat,
 *  and the panel paints that flat fill on the card, so those two overrides stay here.
 *  Panel clears the section fill after the tone, so a tone cannot paint the section full-bleed again.
 *  The panel centres its words with .sk-center from the primitive sheet.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the layout class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector.
 *  The button stays at least 48px. The heading stays an h2 and sets no tracking, so a brand heading rule still reaches it.
 *  cta-split is a hook only. It has no rules of its own. */
export const CTA_LAYOUT_CSS = `
.cta-open{--cta-bg:var(--paper);--cta-cols:minmax(0,1fr) auto;background:var(--cta-bg);color:var(--ink);padding:clamp(1.5rem,4vw,2.75rem) 0;border-top:1px solid var(--line)}
:where(.cta-open).tone-neutral{--cta-bg:var(--band);--cta-card:var(--band)}
:where(.cta-open).tone-accent{--cta-bg:var(--accent);--cta-card:var(--accent);color:var(--accent-ink);border-top-color:transparent}
.cta-panel{--cta-bg:transparent;--cta-cols:minmax(0,1fr);--cta-btn-place:center;border-top-color:transparent}
:where(.cta-open) .wrap{display:grid;grid-template-columns:var(--cta-cols);align-items:center;gap:1rem 2rem}
:where(.cta-open) h2{margin:0;font-size:var(--fs-h2);line-height:1.1;max-width:28ch;text-wrap:balance}
:where(.cta-open) p{margin:.45rem 0 0;max-width:46ch}
:where(.cta-open) .btn{min-height:48px;justify-self:var(--cta-btn-place,auto)}
:where(.cta-panel) .wrap{max-width:36rem;background:var(--cta-card, var(--surface));padding:clamp(1.75rem,3vw,2.5rem);border:1px solid color-mix(in srgb, currentColor 28%, transparent);border-radius:var(--radius-card);box-shadow:var(--shadow-card)}
:where(.cta-panel) h2,:where(.cta-panel) p{margin-inline:auto}
@media (max-width:${MD_MAX}px){
:where(.cta-open) .wrap{grid-template-columns:1fr}
:where(.cta-open) .btn{width:100%;justify-self:stretch}
}
`

export const GALLERY_LAYOUTS = ['grid', 'mosaic', 'columns'] as const
export type GalleryLayout = (typeof GALLERY_LAYOUTS)[number]

/** Mosaic (the first photo spans two by two) and columns (each photo keeps its own shape).
 *  Appended only when a Gallery uses one, so a square grid stays byte-identical.
 *  Both layouts take gallery-open. The span is --gallery-span, which stays 1 and which mosaic sets to 2 from 700px.
 *  Below 700px the grid is one column, so the span stays 1 and does not invent a second column.
 *  The square crop is .sk-r1 from the shared primitives, so this sheet does not repeat it.
 *  .gallery-columns picture and img stay unwrapped. Showcase's .gallery picture is (0, 1, 1), and a :where() wrap would lose to it.
 *  The same specificity, later in the page, wins. A site rule such as .gallery picture still follows this sheet.
 *  No comma inside :where(), so the canvas scoper can prefix each selector. */
export const GALLERY_LAYOUT_CSS = `
.gallery-open{--gallery-span:1}
@media (min-width:${MD}px){
.gallery-mosaic{--gallery-span:2}
}
:where(.gallery-open) > :first-child{grid-column:span var(--gallery-span);grid-row:span var(--gallery-span)}
.gallery-columns picture{display:block;aspect-ratio:auto}
.gallery-columns img{width:100%;height:auto;object-fit:fill}
`

/** Text and image treatment. `contained` is today's photo in the column. The sheet below is emitted only for bleed and overlap. */
export const TEXT_IMAGE_STYLES = ['contained', 'bleed', 'overlap'] as const
export type TextImageStyle = (typeof TEXT_IMAGE_STYLES)[number]

/** Bleed (the photo runs to the viewport edge) and overlap (the copy is a card on the photo).
 *  Appended only when a TextAndImage section uses one, so contained stays byte-identical.
 *  Both take split-open. The pull and the photo radius are custom properties. Overlap sets them
 *  so the photo stays in the column. Bleed sets overflow-x: clip, so a full-viewport photo cannot
 *  scroll the page sideways. The card fill is .sk-fill from the primitive sheet (the surface token).
 *  This sheet sets the ink colour. It does not restate the split grid, the gap, or image-left order.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the style class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector. */
export const TEXT_IMAGE_STYLE_CSS = `
.split-open{--split-pull:max(var(--space),calc((100vw - var(--max)) / 2));--split-radius:0}
.split-bleed{overflow-x:clip}
.split-overlap{--split-pull:0px;--split-radius:var(--radius-media);--split-card:clamp(4rem,12vw,8rem)}
:where(.split-open) .split picture{display:block;min-width:0;max-width:none}
:where(.split-open) .split img{display:block;width:100%;object-fit:cover;aspect-ratio:4/3;border-radius:var(--split-radius)}
:where(.split-overlap) .split-copy{position:relative;z-index:1;color:var(--ink);padding:clamp(1.25rem,3vw,2.25rem);border-radius:var(--radius-card);box-shadow:var(--shadow-card)}
@media (min-width:${MD}px){
:where(.split-open) picture{width:calc(100% + var(--split-pull));justify-self:start}
:where(.split-open) :where(.split-image-left) picture{justify-self:end}
:where(.split-overlap) .split-copy{margin-inline-end:calc(-1 * var(--split-card))}
:where(.split-overlap) :where(.split-image-left) .split-copy{margin-inline:calc(-1 * var(--split-card)) 0}
}
@media (max-width:${MD_MAX}px){
:where(.split-open) picture{width:calc(100% + 2 * var(--split-pull));margin-inline:calc(-1 * var(--split-pull))}
:where(.split-overlap) picture{margin-block-start:calc(-1 * var(--split-card))}
}
`

/** Questions and answers. `accordion` is today's details list. The sheet below is emitted only for columns. */
export const FAQ_LAYOUTS = ['accordion', 'columns'] as const
export type FaqLayout = (typeof FAQ_LAYOUTS)[number]

/** Open questions in two columns. Appended only when an FAQ uses columns, so an accordion stays byte-identical.
 *  The two columns are .sk-c2 from the primitive sheet. This sheet does not repeat that grid.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the layout class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector.
 *  The showcase theme caps .faq at 52rem. Columns lifts that so the pairs use the page width.
 *  Glass stays on accordion details. Columns is open text, so this sheet adds no card surface. */
export const FAQ_COLUMNS_CSS = `
.faq-columns{margin:0;max-width:none;gap:1.75rem clamp(1.5rem,4vw,3.5rem)}
:where(.faq-columns) > div{min-width:0}
:where(.faq-columns) dt{margin:0 0 .45rem;font-weight:700;line-height:1.3;overflow-wrap:anywhere}
:where(.faq-columns) dd{margin:0}
`

/** Pricing layout. `plans` is the tiers grid. The sheet below is emitted only when a page has a Pricing section. */
export const PRICING_LAYOUTS = ['plans', 'list'] as const
export type PricingLayout = (typeof PRICING_LAYOUTS)[number]

/** Plans reuse the shell's `.tiers` grid and `.tier` card. This sheet does not copy them.
 *  A price list and a feature list are that same grid with `.sk-list` (one column, no gap).
 *  `.tier` already draws the card, `.tier-body` the padding, `.tier-amount` the figure and `.eyebrow` the tag.
 *  Both layouts share `.price`, and the mark colour is `--price-mark`. It starts as the line colour.
 *  A highlighted item sets it to the accent, so the plan ring and the list's dotted leader are written once.
 *  The leader is an empty `::after`, so it is not read out. Names share one heading rule; a layout adds only its own difference.
 *  Four plans add `.price-four` at the wide breakpoint only.
 *  Appended only when a page has a Pricing section, after the theme layer, with the other variant sheets.
 *  Selectors stay at (0, 1, 1) or below. A descendant wraps the layout class in :where().
 *  No comma inside :where(), so the canvas scoper can prefix each selector. */
export const PRICING_CSS = `
.price{--price-mark:var(--line)}
.price-mark{--price-mark:var(--accent)}
.price-period,.price-note{margin:0 0 .5rem;color:var(--muted)}
:where(.price) h3{margin:0;font-size:var(--fs-h3)}
:where(.price) .price-feature{margin-top:.35rem;padding-top:.35rem;border-top:1px solid var(--line)}
:where(.price-plans) .tier{display:flex;flex-direction:column}
:where(.price-plans) .tier-body{display:flex;flex-direction:column;flex:1}
:where(.price-plans) h3{margin-bottom:.35rem}
:where(.price-plans) .price-mark{box-shadow:inset 0 0 0 2px var(--price-mark),var(--shadow-card)}
:where(.price-plans) .btn{margin-top:auto}
.price-row{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:.75rem;padding:.7rem 0;border-bottom:1px solid var(--line)}
:where(.price-list) .eyebrow{flex-basis:100%}
:where(.price-list) h3{display:flex;flex:1;align-items:baseline;gap:.75rem;min-width:0;font-weight:700}
:where(.price-list) h3::after{content:"";flex:1;border-bottom:1px dotted var(--price-mark)}
:where(.price-list) .tier-amount{margin:0 0 0 auto;font-size:var(--fs-body)}
:where(.price-list) .price-period{margin:0}
:where(.price-list) .price-note,:where(.price-list) .price-features,:where(.price-list) .btn{flex-basis:100%}
@media (min-width:${LG}px){
.price-four{grid-template-columns:repeat(4,minmax(0,1fr))}
}
`

/** Hero `size`. Only on pages with a sized hero, so other pages stay byte-identical. Beats a theme's default hero height.
 * With the header drawn over the hero, the height includes the header. Short and medium let the hero row shrink to
 * fit; tall and full keep the base minimum for the hero row as well. */
export const HERO_SIZES = ['short', 'medium', 'tall', 'full', 'photo'] as const
export type HeroSize = (typeof HERO_SIZES)[number]
export const HERO_SIZE_CSS = `.hero.hero-short{min-height:min(46vh,26rem)}.hero.hero-medium{min-height:min(68vh,36rem)}.hero.hero-tall{min-height:min(90vh,54rem)}.hero.hero-full{min-height:100vh;min-height:100svh}.hero-lead.hero-short,.hero-lead.hero-medium{grid-template-rows:auto 1fr}@media (max-width:${MD_MAX}px){.hero.hero-short{min-height:min(40svh,20rem)}.hero.hero-medium{min-height:min(56svh,26rem)}.hero.hero-tall{min-height:min(82svh,38rem)}}`

/** Cover options: phone stack, ink, place, panel, headline, inset, photo height.
 *  Emitted only when a Hero uses one, so a default cover stays byte-identical.
 *  Section CSS is emitted last and scoped with [data-sb-css]: `&` is (0, 1, 0), `& h1` is (0, 1, 1),
 *  `& .hero-inner` and `& .btn` are (0, 2, 0). Each option class sits in :where(), so a rule stays at or
 *  below the section rule for the same subject and the owner's CSS wins. A rule keeps one real class or
 *  element, so it still beats the core rule it replaces. No comma inside :where().
 *  Brand customCss stays after this sheet and before section CSS.
 *  Logical properties keep RTL. Media queries use the shared scale. */
export const HERO_OPTIONS_CSS = `
.hero:where(.hero-ink-dark){color:var(--ink)}
.hero:where(.hero-ink-dark)::after,.hero:where(.hero-ink-dark) .hero-inner::before{background:none}
.hero:where(.hero-ink-dark) p{color:var(--ink)}
.hero:where(.hero-ink-dark) .hero-inner{background:color-mix(in srgb,var(--paper) 78%,transparent);padding:1.25rem 1.5rem}
.hero:where(.hero-ink-dark) .hero-ghost{color:var(--ink);border-color:color-mix(in srgb,var(--ink) 55%,transparent);--btn-hover:color-mix(in srgb,var(--ink) 10%,transparent)}
.hero:where(.hero-align-center){text-align:center}
.hero:where(.hero-align-end){text-align:end}
.hero:where(.hero-align-center) .hero-inner,.hero:where(.hero-align-end) .hero-inner{display:flex;flex-direction:column}
.hero:where(.hero-align-center) .hero-inner{align-items:center}
.hero:where(.hero-align-end) .hero-inner{align-items:end}
.hero:where(.hero-align-center) h1,.hero:where(.hero-align-end) h1,.hero:where(.hero-align-center) p,.hero:where(.hero-align-end) p{max-width:none}
.hero:where(.hero-place-top){align-items:flex-start}
.hero:where(.hero-place-center){align-items:center}
.hero-lead:where(.hero-place-top) .hero-inner{align-self:start;margin-block:8vh 0}
.hero-lead:where(.hero-place-center) .hero-inner{align-self:center;margin-block:0}
.hero:where(.hero-place-top) .hero-inner{margin-block:8vh 0}
.hero:where(.hero-place-center) .hero-inner{margin-block:0}
.hero:where(.hero-panel) .hero-inner{background:var(--surface);color:var(--ink);padding:2.25rem;max-width:36rem}
.hero:where(.hero-panel) h1,.hero:where(.hero-panel) p{color:var(--ink);text-shadow:none}
.hero:where(.hero-panel) .hero-inner::before{background:none}
.hero:where(.hero-panel) .hero-ghost{color:var(--ink);border-color:var(--line);--btn-hover:var(--band)}
.hero:where(.hero-run-in) h1,.hero:where(.hero-run-in) .hero-sub{display:inline;max-width:none}
.hero:where(.hero-run-in) .hero-sub{font-family:inherit;font-size:var(--fs-display);line-height:1.05;letter-spacing:-.01em;margin:0;color:inherit}
.hero:where(.hero-ink-dark):where(.hero-run-in) .hero-sub,.hero:where(.hero-panel):where(.hero-run-in) .hero-sub{color:var(--ink)}
.hero:where(.hero-run-in) .hero-sub::before{content:" ";white-space:pre}
.hero:where(.hero-run-in) :where(.hero-inner)>.btn,.hero:where(.hero-run-in) .hero-actions{display:flex;margin-top:1.1rem}
.hero:where(.hero-pair) .hero-inner{display:grid;gap:1.25rem 2rem;align-items:start}
.hero:where(.hero-pair) h1,.hero:where(.hero-pair) .hero-sub{max-width:none;margin:0}
.hero:where(.hero-pair) .hero-sub{color:inherit;font-size:clamp(1.05rem,1.6vw,1.35rem);line-height:1.4}
.hero:where(.hero-inset){width:min(100% - 2 * var(--space),var(--max));margin-inline:auto}
.hero:where(.hero-band){background:var(--band)}
.hero:where(.hero-accent){background:var(--accent)}
.hero:where(.hero-photo){min-height:0;display:grid}
.hero:where(.hero-photo) .hero-media,.hero:where(.hero-photo) .hero-video{position:relative;inset:auto;grid-area:1/1;max-height:min(70vh,36rem)}
.hero:where(.hero-photo) :where(.hero-media) img{position:relative;width:100%;height:auto;max-height:min(70vh,36rem);object-fit:cover}
.hero:where(.hero-photo) .hero-inner{grid-area:1/1;align-self:end}
.hero-open:where(.hero-run-in) h1,.hero-open:where(.hero-run-in) .hero-sub{display:inline;max-width:none}
.hero-open:where(.hero-run-in) .hero-sub{color:var(--ink);margin:0}
.hero-open:where(.hero-run-in) .hero-sub::before{content:" ";white-space:pre}
.hero-open:where(.hero-pair) .hero-copy{display:grid;gap:1rem 2rem}
@media (min-width:${MD}px){
.hero:where(.hero-pair) .hero-inner{grid-template-columns:1fr 1fr}
.hero:where(.hero-pair) .hero-actions,.hero:where(.hero-pair) .btn,.hero:where(.hero-pair) .eyebrow{grid-column:1/-1}
.hero-open:where(.hero-pair) .hero-copy{grid-template-columns:1fr 1fr}
}
@media (max-width:${MD_MAX}px){
.hero:where(.hero-phone-stack),.hero:where(.hero-phone-photo){display:flex;flex-direction:column;align-items:stretch;min-height:0;color:var(--ink)}
.hero:where(.hero-phone-stack){flex-direction:column-reverse}
.hero:where(.hero-phone-stack)::after,.hero:where(.hero-phone-photo)::after,.hero:where(.hero-phone-stack) .hero-inner::before,.hero:where(.hero-phone-photo) .hero-inner::before{background:none}
.hero:where(.hero-phone-stack) .hero-media,.hero:where(.hero-phone-photo) .hero-media,.hero:where(.hero-phone-stack) .hero-video,.hero:where(.hero-phone-photo) .hero-video{position:relative;inset:auto;width:100%;height:min(62vw,22rem);z-index:auto}
.hero:where(.hero-phone-stack) :where(.hero-media) img,.hero:where(.hero-phone-photo) :where(.hero-media) img{position:relative;height:100%}
.hero:where(.hero-phone-stack) .hero-inner,.hero:where(.hero-phone-photo) .hero-inner{width:auto;margin:0;padding:2rem var(--space);background:transparent}
.hero:where(.hero-panel):where(.hero-phone-stack) .hero-inner,.hero:where(.hero-panel):where(.hero-phone-photo) .hero-inner{background:var(--surface);margin-inline:var(--space);padding:1.75rem}
.hero:where(.hero-phone-stack) h1,.hero:where(.hero-phone-photo) h1,.hero:where(.hero-phone-stack) p,.hero:where(.hero-phone-photo) p{color:inherit;max-width:none}
.hero:where(.hero-phone-stack):where(.hero-accent),.hero:where(.hero-phone-photo):where(.hero-accent){color:var(--accent-ink)}
.hero-lead:where(.hero-phone-stack),.hero-lead:where(.hero-phone-photo){display:flex;grid-template-rows:none}
}
`

/** Side-by-side sections. Emitted only when a page has a Columns section.
 *  From 700px, `grid-column` follows `data-col`, so the document order can be the stack.
 *  Below 700px there is one track and an empty column is hidden. Gap is `--sk-gap`. No `order` property.
 *  `grid-row: 1` keeps every column on that one row when the reading order is not left to right.
 *  `min-width: 0` lets a column shrink to its track. */
export const COLUMNS_CSS = `
.sk-columns{display:grid;grid-template-columns:1fr;gap:var(--sk-gap)}
.sk-col{min-width:0}
.sk-col[data-align=top]{align-self:start}
.sk-col[data-align=middle]{align-self:center}
.sk-col[data-align=bottom]{align-self:end}
.sk-col:empty{display:none}
@media (min-width:${MD}px){
.sk-columns[data-ratio="1:1"]{grid-template-columns:1fr 1fr}
.sk-columns[data-ratio="2:1"]{grid-template-columns:2fr 1fr}
.sk-columns[data-ratio="1:2"]{grid-template-columns:1fr 2fr}
.sk-columns[data-ratio="1:1:1"]{grid-template-columns:1fr 1fr 1fr}
.sk-columns[data-ratio="1:2:1"]{grid-template-columns:1fr 2fr 1fr}
.sk-columns[data-ratio="1:1:1:1"]{grid-template-columns:1fr 1fr 1fr 1fr}
.sk-col[data-col]{grid-row:1}
.sk-col[data-col="1"]{grid-column:1}
.sk-col[data-col="2"]{grid-column:2}
.sk-col[data-col="3"]{grid-column:3}
.sk-col[data-col="4"]{grid-column:4}
.sk-col:empty{display:block}
}
`

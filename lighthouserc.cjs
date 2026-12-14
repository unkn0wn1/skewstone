// Lighthouse CI for the published Riverside demo, Haven, Ledger, Atelier and Gather (mobile, 3 runs, median).
const origin = process.env.SITE_QUALITY_ORIGIN ?? 'http://127.0.0.1:4173'
const havenOrigin = process.env.SITE_QUALITY_HAVEN_ORIGIN ?? 'http://127.0.0.1:4175'
const ledgerOrigin = process.env.SITE_QUALITY_LEDGER_ORIGIN ?? 'http://127.0.0.1:4176'
const gather = process.env.SITE_QUALITY_GATHER_ORIGIN ?? 'http://127.0.0.1:4177'
const atelierOrigin = process.env.SITE_QUALITY_ATELIER_ORIGIN ?? 'http://127.0.0.1:4178'

/** @type {import('@lhci/cli').Config} */
module.exports = {
  ci: {
    collect: {
      url: [
        `${origin}/`,
        `${origin}/about/`,
        `${origin}/stories/`,
        `${origin}/give-food/`,
        `${havenOrigin}/`,
        `${havenOrigin}/about/`,
        `${havenOrigin}/get-help/`,
        `${havenOrigin}/give/`,
        `${havenOrigin}/volunteer/`,
        `${havenOrigin}/stories/`,
        `${havenOrigin}/stories/sample/`,
        `${ledgerOrigin}/`,
        `${ledgerOrigin}/services/`,
        `${ledgerOrigin}/services/advice/`,
        `${ledgerOrigin}/prices/`,
        `${ledgerOrigin}/about/`,
        `${ledgerOrigin}/contact/`,
        `${atelierOrigin}/`,
        `${atelierOrigin}/work/`,
        `${atelierOrigin}/work/sample/`,
        `${atelierOrigin}/studio/`,
        `${atelierOrigin}/contact/`,
        `${gather}/`,
        `${gather}/whats-on/`,
        `${gather}/whats-on/sample-event/`,
        `${gather}/hire/`,
        `${gather}/join/`,
      ],
      numberOfRuns: 3,
      settings: {
        formFactor: 'mobile',
        screenEmulation: { mobile: true, width: 360, height: 640, deviceScaleFactor: 2, disabled: false },
        // Quiet CI: no Chrome noise about missing GPU.
        chromeFlags: '--no-sandbox --disable-dev-shm-usage --headless=new',
      },
    },
    assert: {
      // Riverside golden baseline (mobile, 3-run median): perf 0.99–1.00, a11y 1.00,
      // best-practices 1.00. SEO category stays ~0.69 because the demo sets noindex;
      // LHCI cannot exclude is-crawlable from that score, so assert the other SEO audits
      // individually and leave is-crawlable off (do not make the golden indexable for CI).
      assertions: {
        'categories:performance': ['error', { minScore: 0.95 }],
        'categories:accessibility': ['error', { minScore: 0.95 }],
        'categories:best-practices': ['error', { minScore: 0.95 }],
        'is-crawlable': 'off',
        'document-title': ['error', { minScore: 1 }],
        'meta-description': ['error', { minScore: 1 }],
        'http-status-code': ['error', { minScore: 1 }],
        'link-text': ['error', { minScore: 1 }],
        'crawlable-anchors': ['error', { minScore: 1 }],
        'hreflang': ['error', { minScore: 1 }],
        'canonical': ['error', { minScore: 1 }],
        'robots-txt': ['error', { minScore: 1 }],
        'image-alt': ['error', { minScore: 1 }],
      },
    },
    upload: {
      target: 'filesystem',
      outputDir: '.lighthouseci',
    },
  },
}

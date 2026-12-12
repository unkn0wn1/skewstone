// Lighthouse CI for the published Riverside demo site (mobile, 3 runs, median).
const origin = process.env.SITE_QUALITY_ORIGIN ?? 'http://127.0.0.1:4173'

/** @type {import('@lhci/cli').Config} */
module.exports = {
  ci: {
    collect: {
      url: [
        `${origin}/`,
        `${origin}/about/`,
        `${origin}/stories/`,
        `${origin}/give-food/`,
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
      // best-practices 1.00, seo 0.69 (demo sets noindex). Thresholds sit just under that.
      assertions: {
        'categories:performance': ['error', { minScore: 0.95 }],
        'categories:accessibility': ['error', { minScore: 0.95 }],
        'categories:best-practices': ['error', { minScore: 0.95 }],
        'categories:seo': ['error', { minScore: 0.65 }],
      },
    },
    upload: {
      target: 'filesystem',
      outputDir: '.lighthouseci',
    },
  },
}

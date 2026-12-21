# How to compare a rebuild at fixed widths

**Type:** how-to.

When you rebuild an existing site in Skewstone, compare the old page and the new page at a fixed set of widths. Do not chase pixel parity at every width. A phone, a small tablet, a laptop and a wide desktop are enough to catch layout that breaks.

From a checkout, with Playwright's Chromium already installed as a dev dependency:

```bash
npm run compare-widths -- https://old.example.org/ https://new.example.org/
```

The first URL is the reference (left). The second is the Skewstone page (right). One URL photographs that page alone. Defaults:

- `--widths 360,390,768,1024,1366,1920`
- `--height 2400` (use `0` for the full page)
- `--out ./compare/<timestamp>/`

Each width writes `<width>.png`. The terminal reports whether either page scrolls sideways and lists up to five visible elements that stick out past the right edge. Hidden nodes, closed `<details>` and boxes clipped by an overflow ancestor are left out, so a closed mobile menu should not count.

If a cookie banner covers the old site, hide it before the capture. `--dismiss` takes a CSS selector and removes matching nodes on the first URL:

```bash
npm run compare-widths -- https://old.example.org/ https://new.example.org/ --dismiss "#CybotCookiebotDialog"
```

A bad URL or width stops with a clear error. A page that fails to load exits non-zero.

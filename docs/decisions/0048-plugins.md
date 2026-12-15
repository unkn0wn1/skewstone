# 0048: Plugins

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** [0020](0020-plugins.md)

## Decision

A plugin is a manifest, templates, CSS and assets. The server does not run package code. Official packages are signed. An editor or above may install one. There is no public marketplace.

The `site/` layer in [0006](0006-site-layer.md) was another extension path. It was never built. `site/` holds the marketing readme only. That record is retired. A later need for compiled blocks is a new decision with a different path.

The public demo's plugin locks are [0049](0049-demo.md).

## Consequences

- `tests/plugins-signature.test.ts` is the gate for signatures.
- A check that package code is never executed belongs here when it is written. Do not attach it to the content model.

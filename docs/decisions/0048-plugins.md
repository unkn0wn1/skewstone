# 0048: Plugins

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** [0020](0020-plugins.md)

## Decision

A plugin is a manifest, templates, CSS and assets. The server does not run package code. Official packages are signed. An editor or above may install one. There is no public marketplace.

The `site/` layer in [0006](0006-site-layer.md) was another extension path. It was never built. `site/` holds the marketing readme only. That record is retired. A later need for compiled blocks is a new decision with a different path.

The public demo's plugin locks are [0049](0049-demo.md).

## Today and target

**Today.** Install and signature checks are in `server/services/plugins/install.ts` and `tests/plugins-signature.test.ts`. The server does not run package code. A package with outside origins does not install for a non-operator until a second call sends `confirmOrigins: true`. The origins are stored as `cspJson`. The `plugin.installed` audit row does not list them. At render, `render.ts:renderPluginBlock` and `buildCsp` put those origins on the page Content-Security-Policy. An endpoint setting can add one more confirmed https origin on the pages that draw the block. The settings-driven head link check is [0042](0042-one-core-and-ai-parity.md) section 5.

**Target.** The origins are part of the one install request. Role alone decides, and there is no second call. The list is enforced at runtime by that policy, and it is written on the audit row. Uninstall stops later calls and cannot recall what was already sent, so the list is the safety net. The handler rewrite, dropping `confirmOrigins` and writing the origins on the audit row, is plan PR 13 on PR #287. A test that package code is never executed is still to write.

## Consequences

- `tests/plugins-signature.test.ts` is the gate for signatures.
- A check that package code is never executed belongs here when it is written. Do not attach it to the content model.

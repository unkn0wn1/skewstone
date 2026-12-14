# Releasing

Skewstone is pre-alpha. Releases are cut by a maintainer when there is something worth moving the public demo for, not
after every merge. Versions follow semantic versioning; while the version is 0.x, a minor bump may break things.

## Every change

1. Work on a branch, open a pull request against `main`.
2. CI (`.github/workflows/ci.yml`) runs typecheck, unit tests, API tests and the Playwright e2e suite. `main` is protected: those checks must
   pass, and nobody force-pushes to it.
3. When the change is visible to users, operators or plugin authors, add one file
   `changes/unreleased/<slug>.md`. The file is a single changelog bullet (`- **Title.** What changed.`), in the same
   prose as [CHANGELOG.md](../CHANGELOG.md). Leave the **Unreleased** heading in that file as the pointer it is.
   Two pull requests that each add their own file do not conflict.
4. Merge with a merge commit.

The docs site does not render the changelog. Fragments stay in the repository, and they are not copied into
`docs-site/`. A release folds them into CHANGELOG.md; that file is what a reader of the repository sees.

## Cutting a release (maintainers)

1. On a branch, fold the fragments and bump the version. `npm run changelog:release -- X.Y.Z` writes
   `## vX.Y.Z (date)` (today's UTC date; pass `--date YYYY-MM-DD` to set it) above the previous release, in
   lexicographic order of the fragment filenames, then deletes those files. With none left it does not change
   CHANGELOG.md, so running it again is safe. Bump `version` in `package.json`. Open a PR and merge it when CI is
   green. When the minor version changes, widen the `sitebuilder` range of every official plugin to include it and
   bump each plugin's `version`: the core refuses a plugin whose range leaves it out, and the demo's golden build
   stops on one.
2. Tag the merge commit on `main` with an annotated tag and push it:
   `git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z`.
3. Create the GitHub Release from the tag, pasting that version's CHANGELOG section as the notes:
   `gh release create vX.Y.Z --title vX.Y.Z --notes-file <notes.md>`.
4. Optionally move the public demo to the tag with `deploy/skewstone/deploy-demo.sh vX.Y.Z` (see
   [deploy/skewstone/README.md](../deploy/skewstone/README.md)). It has its own rollback. If the official plugins
   changed, sign the repository and publish it to both trees first
   ([how-to/plugins-and-signing.md](how-to/plugins-and-signing.md)): CT 119
   (`/srv/skewstone-public/plugins`, served as `plugins.skewstone.com`) and CT 117
   (`/srv/skewstone/plugins`, the demo golden). The golden build installs every index entry, so that index must
   not list a version this tag rejects.

There is no published Docker image yet. Self-hosters build the image from the tag (`docker compose build`), as in
[operations](16-operations.md#upgrades).

## npm packages

`packages/create-skewstone-plugin` is versioned and published on its own by a maintainer. Bump its `package.json`,
note it in a changelog fragment (`changes/unreleased/<slug>.md`), and publish from a clean checkout of the tagged commit.

## Official plugins

Official plugin packages are signed by a maintainer with the plugin signing key, which never goes into the repo, CI
or the demo host. Contributors never need it.

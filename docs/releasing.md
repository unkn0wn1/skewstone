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
   CHANGELOG.md, so running it again is safe. The same command pins `deploy/docker-compose.yml` to
   `ghcr.io/unkn0wn1/skewstone:X.Y.Z` (no leading `v`, matching `package.json`). The same command refuses to
   write anything when an official plugin's `sitebuilder` range rejects `X.Y.Z`. Bump `version` in `package.json`.
   Open a PR and merge it when CI is green. When the minor version changes, widen the `sitebuilder` range of every
   official plugin to include it and bump each plugin's `version`: the core refuses a plugin whose range leaves it
   out, and the demo's golden build stops on one. Unit tests require every official plugin to accept the
   version in `package.json`, and while that version is still behind 0.4.0 they must also accept 0.4.0, so
   that widen has to land before the bump.
2. Tag the merge commit on `main` with an annotated tag and push it:
   `git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z`.
   Pushing the tag runs [`.github/workflows/publish-image.yml`](../.github/workflows/publish-image.yml). It builds
   `deploy/Dockerfile` for linux/amd64 and linux/arm64 on native runners and pushes
   `ghcr.io/unkn0wn1/skewstone:X.Y.Z`. A tag without a prerelease suffix also moves `:latest`. The workflow refuses
   a tag whose version does not match `package.json`. Dry-run both architectures without pushing:
   `gh workflow run publish-image.yml --ref <branch> -f dry_run=true`.
   GitHub only dispatches a workflow that already exists on `main`. Until the first merge, a pull request that
   touches the workflow or the Dockerfile dry-runs the same build.
3. Create the GitHub Release from the tag, pasting that version's CHANGELOG section as the notes:
   `gh release create vX.Y.Z --title vX.Y.Z --notes-file <notes.md>`.
4. If the official plugins changed, sign the catalogue ([how-to/plugins-and-signing.md](how-to/plugins-and-signing.md))
   and publish it before the public demo moves to the tag. The demo's golden build installs every index entry, so
   that index must not list a version this tag rejects. Publishing the catalogue and moving the demo happen on the
   project's own hosts, and those steps are in the maintainers' private ops repository. Those hosts can pull
   `ghcr.io/unkn0wn1/skewstone:X.Y.Z` instead of building.

The first push of the GHCR package is private. A maintainer opens the package on GitHub, Package settings, and
changes visibility to Public. Until that is done, `docker compose pull` on a fresh server fails.

Verify a pulled image:

```bash
cosign verify ghcr.io/unkn0wn1/skewstone:X.Y.Z \
  --certificate-identity-regexp 'https://github.com/unkn0wn1/skewstone/\.github/workflows/publish-image\.yml@refs/tags/v.*' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify oci://ghcr.io/unkn0wn1/skewstone:X.Y.Z --repo unkn0wn1/skewstone
```

Self-hosters pull that image, as in [operations](16-operations.md#upgrades). Building from source stays available
with `deploy/docker-compose.build.yml`.

## npm packages

`packages/create-skewstone-plugin` is versioned and published on its own by a maintainer. Bump its `package.json`,
note it in a changelog fragment (`changes/unreleased/<slug>.md`), and publish from a clean checkout of the tagged commit.

## Official plugins

Official plugin packages are signed by a maintainer with the plugin signing key, which never goes into the repo, CI
or the demo host. Contributors never need it.

# Plan: git hooks that work in worktrees, and a cheap branch-delete push

Slug: `repo-hooks`. Size S. Dev-server port if needed: 3101.

## Problem

1. Git hooks are skipped in a fresh worktree. `core.hooksPath` is `.husky/_`, a relative path to a git-ignored folder
   that husky creates on `npm install` (the `prepare` script). A new worktree has no `.husky/_`, so git finds no
   pre-commit or pre-push hook and runs nothing. Agents work in worktrees, so their pushes skip typecheck and tests.
2. `git push origin --delete <branch>` runs the full pre-push suite (typecheck plus `npm test`, about 3.5 minutes)
   though it pushes no code.
3. Docs mismatch: `docs/04-gui.md` says Share preview is for admins, but `shared/roles.ts` has
   `'preview.share': 'publisher'`. The code is right; fix the docs (search all of `docs/` and `docs-site/` for the
   same claim).

## Scope

- Make hooks run in any worktree without a manual step. Options to weigh: point `core.hooksPath` at a tracked folder
  (for example `.husky`, with husky's own wrapper), or a `post-checkout` that runs `npx husky` (doesn't help: it's a
  hook), or a small tracked wrapper. Pick the simplest that works for `git worktree add` with no extra command, and
  still works for a normal clone after `npm install`. Check what husky 9 supports.
- The pre-push hook reads the ref lines git passes on stdin. If every pushed ref is a delete (local sha all zeros),
  exit 0 at once. Otherwise run the checks as today.
- Fix the Share preview docs.
- Update `CONTRIBUTING.md` (or wherever hooks and worktrees are described; search for `husky`) to say what happens.

Out of scope: changing what the hooks check.

## Acceptance

- `git worktree add /tmp/x origin/main` followed by a commit there runs lint-staged, and a push runs the pre-push
  checks, with no `npx husky` step. Describe how you verified this in the PR.
- `git push origin --delete some-branch` returns in seconds.
- A normal push still runs typecheck and tests.

## Tests

If the hook logic is in a script, add a small vitest test that feeds it delete-only and mixed stdin. Otherwise
describe the manual check in the PR.

## Decision

Husky 9.1.7 (`prepare`: `husky`) always sets `core.hooksPath` to `.husky/_` and rewrites that directory. Pointing
`core.hooksPath` at `.husky` would be undone by the next `npm install` or `npx husky`. The runner it writes is
committed instead, so a worktree of a clone that has already run `npm install` has the hooks with no extra command.
A fresh clone still runs nothing until `npm install` sets `core.hooksPath`.

A pre-push with no ref lines still runs the checks. A list where every local sha is all zeros (sha-1 or sha-256)
exits 0 before typecheck and tests.

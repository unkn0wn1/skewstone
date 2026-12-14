# Principles

Every design decision is checked against these. When two pull in different directions, the earlier one usually wins.

## 1. AI-first, AI–user parity

- Skewstone is an AI-first CMS. That is the main point: the usual way to build and change the site is to ask an AI.
- The AI can do everything a user can do. Every AI operation is the same as a user operation: same services, same Zod block and page-type checks (`validatePageDoc`), same publish, same undo.
- Rights come only from the role of the person who issued the token (`can()` in `shared/roles.ts`). Token minting cannot exceed the maker's role. There is no separate rulebook for AI. Source of truth: [ADR 0005](decisions/0005-rollback-and-approval.md).

## 2. As simple as possible

- Fewest moving parts that do the job well. Every new service, dependency or layer has to earn its place.
- Prefer one way of doing a thing over a configurable choice of three.
- If a feature can wait, it waits. Ship a small thing that works.
- Example: no Varnish, because nginx serving static files (with Cloudflare or Caddy in front) is already fast (see [ADR 0002](decisions/0002-no-varnish-cloudflare-mandatory.md)).

## 3. Speed is a feature

- Published pages are static HTML. No server rendering on each request.
- No client-side JavaScript on a page unless a block genuinely needs it (for example a donation form embed), and then only on that page.
- Images are resized and converted automatically. Nobody should be able to upload a 6 MB photo and ship it to a phone.
- The speed advisor tells people, in plain English, what is slowing a page down before it goes live.
- Performance budgets are part of the design, not an afterthought.

## 4. Guardrails by design, not by policy

- Prefer designs that make a mistake hard over rules people must remember. Access is checked with `can()` for every principal (person, assistant, or agent token) inside one middle tier, `invoke(...)`; MCP, REST, chat and the GUI are thin adapters ([02-architecture.md](02-architecture.md)).
- Content edits go through the same validated block and page-type ops as the UI; public output is static HTML.
- Every mutating registry op declares undo (draft, snapshot, or exempt with a reason). Site content is undoable: pages, blocks, sections, media, brand, nav, page types and publishes. Access settings (users, roles, the operator flag, invites, agent tokens) are exempt and audited, not undone. One `changes` log; undo re-authorizes as the original op; `describe_op` shows the undo kind; admin undo is `admin_undo_change` ([ADR 0029](decisions/0029-every-write-undoable.md)). Site rollback stays in `server/services/publish.ts`.
- Third-party scripts only load from an allow-list of domains (or from Custom HTML when that site setting is on).
- Plugins: signed official packages are trust `official`; unsigned installs are allowed as trust `self` for roles that may install plugins. Same rule for AI and humans.

## 5. Stay on the product

- The in-app assistant is not a general-purpose chatbot. Off-remit requests (general questions, writing emails, coding help unrelated to the site) are declined and redirected.
- Its sessions are task-scoped (one page, template, brand or image) for focus ([ADR 0012](decisions/0012-ai-panel-screens-v1.md)). An agent token has the owner's full tools, still through the same `can()` check.
- See [12-ai-harness.md](12-ai-harness.md) and [agent-gateway.md](agent-gateway.md).

## 6. Own your site

- Self-hostable on one small server.
- Content is plain JSON that can be exported at any time.
- Bring your own AI model key, so the organisation controls cost and provider.
- No lock-in to a hosted platform, a page builder vendor or a single agency.

## 7. Beautiful by default

- The starter blocks and templates should look modern and polished out of the box.
- The brand wizard should make it hard to produce something ugly or off-brand.

## 8. Borrow good ideas

- Reuse proven open-source parts for the hard bits (Nuxt, sharp, Lighthouse).
- Borrow good designs (for example Puck's `{ type, props }` block shape) rather than inventing new ones.
- Keep compatible with other tools where it costs little.

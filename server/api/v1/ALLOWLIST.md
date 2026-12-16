# Permanent HTTP allowlist for `/api/v1`

Routes outside this list must call `invoke(guiPrincipal(…))` only: no `can()` /
`requireCan()`, and no imports from `server/services/**` except
`server/services/agent/operations`. Enforced by `tests/api-v1-thin-adapters.test.ts`.

| Path prefix / file | Why it stays HTTP |
|---|---|
| `auth/**` | Session cookie, password, invite (`auth/invite/accept`, and `auth/invite/check`, which reads a link without using it), and TOTP enrolment — not registry ops. |
| `demo/**` | Demo sandbox reset/status — install-local, not site ops. |
| `health.get.ts` | Liveness probe; no actor. |
| `preview/**` | Draft HTML/asset/media streaming for the editor canvas. |
| `media/[id]/view.get.ts` | Binary media streaming with etag/CSP. |
| `media/[id]/files/**` | Named binary file streaming. |
| `settings/ai/xai/**` | xAI OAuth device login poll/start/cancel (browser device flow). |
| `settings/mail/google/callback.get.ts` | Google OAuth browser callback. |
| `ai/sessions/**` | SSE chat transport; content mutations already go through `invoke(chatPrincipal)` inside `runAiTurn`. |
| `ai/status.get.ts` | Availability/caps for the assistant UI (read-only status). |
| `media/index.post.ts` | Multipart parse + size gate only; then `invoke(…, 'upload_media', { files, reason })`. May import `services/errors` and `uploadRequestCap`. |
| `plugins/index.post.ts` | Multipart parse + size gate only; then `invoke(…, 'install_plugin_archive', buffers)`. May import `services/errors`. |
| `[...].ts` | Generated gui door, including `GET /openapi.json` for a signed-in session. Unnamed so a method a file does not implement still answers with the API error, not the HTML app. |

Page briefs mutate drafts via `build_page_brief` / interview ops through `invoke`. AI session SSE stays on the allowlist because tool calls already use `invoke(chatPrincipal)`.

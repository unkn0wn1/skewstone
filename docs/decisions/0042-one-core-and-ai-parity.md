# 0042: One core and AI parity

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** the parity half of [0005](0005-rollback-and-approval.md), [0018](0018-agent-gateway.md), [0033](0033-page-ot-stays-gui-only.md), and [0039](https://github.com/unkn0wn1/skewstone/pull/287) in full

This record is the current statement of 0039. The decisions below are the decisions. They are not a summary that leaves the rest on the superseded record.

The order of work is the [PR plan](https://github.com/unkn0wn1/skewstone/blob/branch/architecture-review-core-layer-2031/docs/reviews/2026-12-architecture-review.md#pr-plan) on PR #287. PR numbers below are that plan's numbers. PR 1 landed as #289.

## 1. One source of truth

**Today.** `invoke()` at `server/services/agent/operations.ts:2222` parses and dispatches. It does not call `can()` or `authorise()` on any path. The GUI branch (`:2226`) uses `runGui` and `guiInput`. The chat branch (`:2236`) uses `runChat` and `chatInput`. The token branch (`:2250`) checks a read-only token, deny rules and rate limits, then calls `run`. Rights are checked inside services and handlers. `update_user` is the exception that #289 closed: `updateUser` in `server/services/users.ts:89-90` refuses a caller who lacks `users.manage`, whichever door reached it. That check is in the service, not in `invoke()`. There is no `server/services/policy/`.

**Target.** All business logic and authorisation live in the service layer behind `invoke(op, input, principal)`. Nothing else decides rules. `invoke()` over one operation registry is the only entry point. It validates the input against the operation's one schema, calls `authorise()`, executes, and writes undo or audit in the same transaction. Nothing else may reach a service that writes. Plan PR 4 makes `invoke()` call `authorise()`. Plan PR 7 puts the write, the undo record and the audit row in one transaction.

An operation is one definition: one input schema, one right, one `execute` (or `prepare` outside the transaction and `commit` inside it), one undo kind, one audit record and one result. Clients differ by transport. When two clients need different inputs, they are two operations, and both are on every door. The builder's whole-document save becomes `replace_brand`, beside `edit_brand`. A surface limit (`surfaces`) names the ADR that allows it. Wire names are snake_case. The operation's code may read the caller's identity id. It never reads a role or the operator flag. A target found while running goes through `requireTarget`, which throws the policy's refusal.

The right is one of: a rung of the ladder, `self` (the caller's own rows), or `public` (no right). Target rules are a closed list in the policy module, never in a handler: a right that depends on the input, a role ceiling, not-self, operator-only, owner-or, token reach, a deny scope, and the access invariants (no site role on an operator, and an operator remains). A refusal comes before any lookup or write.

`resolvePrincipal` is the only builder of a principal. `authorise` is the one decision, in this order: the identity is active and has a membership, or is an operator; narrowing (a read-only token on a write, deny rules, the site list, pause, the token's rate budget, chat focus); the access invariants, which bind operators too; the operator flag; the ladder; the target rules. `capabilities` replaces `canCallOperation`, `canCallAsActor` and the hand-kept `operationRight` table, so listing and calling use the same declared right. `ACTIONS` in `shared/roles.ts` stays as data.

`invoke()` gives the operation a call context: the operation name, the principal (channel and token id, never the secret), the reason and a request id. `audit()` reads those from the context. The audit channel is derived from it: `gui` stays `gui`, `chat` becomes `ai`, `rest` and `mcp` become `token` (or `oauth` for an external login), and `system` stays `system`. The door itself goes in the row's details. Plan PR 6 adds the call context.

The core is three things: operations, the policy module and the domain services. The policy module decides who may. An operation decides what happens and in what order. Domain services hold the rules about data. Clients make no decision.

A principal carries an identity id (null only for the system principal), the site, the stored role (kept for an operator too), the operator flag, narrowing, a channel (`gui`, `chat`, `rest`, `mcp` or `system`), an optional token id and name (never the secret), and an optional assistant session id. Narrowing is a token (read or draft, deny rules, an optional site list) or chat focus (one target). A write is level `draft`, `decide` or `manage`. An operation may name aliases, a deny action, a per-channel redact (the alert address, shown as origin or omitted), and a publish budget that counts against a token's publish limits. Audit `changes` hold only names listed in the operation's audit fields.

Code lands as `server/services/ops/` (define, invoke, the registry, one file per area), `server/services/policy/`, `server/services/people/`, `server/services/tokens/`, `server/services/mail/`, `server/services/audit/`, domain services that call no `can()`, and `server/adapters/{rest,mcp,chat}/`. `app/` and `scripts/` are clients. `server/services/agent/` moves as each area is rewritten. There is no rename-only pull request.

## 2. Every client uses that one path

**Today.** The GUI, chat, MCP and agent REST each have a branch inside `invoke()`, and the GUI and chat branches skip the token checks. Kit apply writes by importing services (`server/services/kits/apply.ts` imports `editBrand`, `applyPageOps`, `uploadMedia`, `createPage` and the publish helpers). Jobs are rows claimed in `server/services/jobs.ts` and run as services, not as a principal through `invoke()`. There is no product CLI that calls the API. `packages/create-skewstone-plugin` is a file tool, not a client of the registry. Install, seed and the demo golden are not `invoke()` calls as a system principal.

**Target.** GUI, REST, MCP, the CLI, jobs and kit apply all go through `invoke()`. The GUI is a client of the API like any other, with no private shortcuts: no `runGui`, no `guiInput`, no camelCase body, no omitted `reason`. It sends the same snake_case bodies REST takes, shows controls from `capabilities` and from each item's `affordances`, and never imports `can` or reads the operator flag to decide. Plan PR 8 is the one router. Plan PR 18 is the browser. Plan PR 19 is kit apply. Plan PR 20 is the CLI and the bootstrap tools.

Jobs run effects an operation queued, as the system principal. They are not a way into an operation that skips `invoke()`. Install, seed and the demo golden call `invoke()` as the system principal. File-level tools that call no service, such as backup restore and the migrations, run with the builder stopped and stay on an allowlist.

## 3. REST and MCP are thin adapters

**Today.** Two HTTP APIs are mounted: the builder under `/api/v1` and the agent REST door under `/agent/v1`. MCP is JSON-RPC over HTTP at `/agent/mcp` (`server/routes/agent/mcp.ts`), and `handleRpc` runs in process. Bearer calls bypass Cloudflare Access only on `/agent` (`server/middleware/00.access.ts:9-12`), and only when `SITEBUILDER_AGENT_ACCESS=bypass`. GUI bodies and agent bodies differ. Six read pairs are two implementations of one read: `list_agent_changes` and `list_changes`, `get_agent_change` and `get_change`, `preview_agent_change` and `preview_change`, `list_templates` and `list_page_types`, `embed_screen` and `list_embeds`, `get_site_part_doc` and `get_site_part`.

**Target.** REST and MCP are thin network adapters on the same server.

- One REST API is the only HTTP API. It is generated from the registry, one endpoint per operation, the same body and the same error shape for every caller. The builder's `/api/v1` routes and the agent REST door merge into one router. GUI-specific handlers are deleted as each area moves (plan PRs 8, then 9 to 17).
- A request carries a bearer token or a session cookie, one or the other, never both. A cookie request also passes the CSRF origin check.
- Every caller sends snake_case JSON. Read results carry `affordances` for rules about one item, computed in the core, so the browser can say why without deciding.
- The six twin reads merge. The GUI uses the same operations. Old names stay as aliases only for the period in open question 2.
- MCP is JSON-RPC over HTTP, or over stdio, at `/mcp`. The adapter calls `invoke()` directly in process with the token's principal. It never calls our own REST API over HTTP, so there is one auth check, not two. It frames JSON-RPC, builds `tools/list` from `capabilities()`, and adds the untrusted-content notice as framing. A remote MCP server, if one is ever needed, is a REST client of this API. The one way in is `invoke()`, whether or not there is a network hop.
- The CLI is a token-authenticated REST client of that same API. Its audit rows are `token` rows.
- The assistant adapter runs in process, resolves aliases, and fills the bound target's id from the session.
- The only other HTTP endpoints are transport the registry cannot carry: sign-in and its steps, binary file streaming, OAuth callbacks, the assistant's event stream, and health. The MCP endpoint is MCP, not a second API.
- Routers are merged. A REST handler or an MCP tool may decode, call `invoke()` and encode. It may not declare a schema for business fields, call `can()`, read a role or the operator flag, touch the database, or pick defaults.

**Tests, once the target is built.** A missing check fails CI. The counts of today's offenders may only go down. `tests/api-v1-thin-adapters.test.ts` folds into the boundaries test. No new lint tool: the tests read the source. Plan PR 3 is the role matrix. Plan PR 5 is the boundary ratchets.

| Rule | Test |
| --- | --- |
| `invoke()` calls `authorise()` for every operation. A principal without the right is `forbidden` before any lookup or write, on every door | `tests/architecture/role-matrix.test.ts` |
| The same allow or deny for a publisher, an editor, an admin and an operator, as a person and as a token, on every door, agreeing with `capabilities()` where the right does not depend on the target | the same file |
| One input schema, one `execute` (or `prepare` and `commit`), a declared right; writes declare undo and audit; a surface limit names an ADR; each documented example parses | `tests/architecture/registry.test.ts` |
| Only `server/services/policy/**` imports `can`, `canOnSite` or `ACTIONS`, or reads the operator flag or the stored role in a condition | `tests/architecture/boundaries.test.ts` |
| The only route files under `server/api/**` and `server/routes/**` are the generated REST router, the MCP endpoint and the transport list | the same file |
| Adapters only decode, call `invoke()` and encode. They, the middleware, `server/adapters/**` and `app/**` do not import `server/db/**`, `drizzle-orm` or the domain services, and do not call `.prepare(` | the same file |
| No write path bypasses `invoke()`, kit apply and the CLI included. `scripts/**` imports nothing from the server except the bootstrap tools and the file-level allowlist | the same file |
| Only `server/services/audit/**` inserts into `audit_events` | the same file |

## 4. `authorise()` on every operation

**Today.** `invoke()` authorises nothing. `can()` is called from services and handlers. The only `can()` call in `operations.ts` outside that scattering is at line 1864, which is not inside `invoke()`. `update_user` is fixed in the service (#289), as above.

**Target.** `invoke()` calls `authorise()` for every operation, for every principal. The role-matrix test fails CI when a check is missing. Plan PR 4.

## 5. AI

There is no AI-only rulebook. A person, the builder assistant and an agent token reach the same operations and are allowed or refused by the role of the person ([0005](0005-rollback-and-approval.md), [0043](0043-access-roles-and-tokens.md)). A confirmation requirement, if one is ever added, belongs to the operation and the caller's role and applies to humans and agents alike.

**Today.** An assistant session is bound to one target and to that task's tools. `checkToolCall` in `shared/ai-tasks.ts:68` refuses a tool outside the task list and a target other than the one the session was opened for. The comment at `shared/ai-tasks.ts:38-43` says that binding is focus, not a permission. The app starts `page_edit` only. `template`, `brand_design`, `new_page` and `alt_text` are task types with no screen (open question 3).

Content edits are drafts until publish ([0018](0018-agent-gateway.md): drafts by default). Publish is allowed by the role, for a person and for a token the same way. Page OT (`apply_page_ops`, `undo_page_op`, `list_page_ops`) stays GUI-only (`GUI_ONLY_OPERATIONS` at `operations.ts:1987`, [0033](0033-page-ot-stays-gui-only.md)). The assistant and a token edit a page through the block operations.

No operation requires a person to confirm before it runs. **Today: none.** MCP guidance tells the model to let a person confirm high-stakes edits, and the tool text says that guidance is not enforced (`server/services/agent/mcp-docs.ts`, `HINT_DELETE` in `operations.ts`). `confirmOrigins` on a domain call is an input of that operation, the same field for every caller.

A token acts as its owner and can only be narrowed. Expiry defaults to 90 days unless "never" was chosen at mint time. The rule is [0043](0043-access-roles-and-tokens.md). Deny rules, rate limits and auto-pause are narrowing, and they apply to every channel that carries them.

Jobs and bootstrap do not run as the system principal. They call services, as section 2 says.

**Target.** The session binding becomes chat-focus narrowing in the policy module (plan PR 17). The session stays bound to one target and to that task's tools. Jobs and bootstrap run as the system principal (plan PRs 19 and 20). Token rules stay as 0043 states them. A confirmation, when one exists, is a property of the operation and the caller's role, and it applies to a person and to a token the same way.

## 6. What stays

- Page OT stays GUI-only. It is a surface limit that names 0033.
- Undo kinds and exemptions stay as [0044](0044-undo-and-audit.md). The change is that undo is recorded in the write's transaction (plan PR 7).
- Operation docs, hints and the error catalogue stay. The untrusted-content notice is MCP framing.
- Content is validated in the domain service (`applyPageOps` and the block schemas, [0047](0047-content-model.md)).
- Token deny rules, rate limits and auto-pause stay. They are narrowing.

## 7. Rejected alternatives

- **A separate agents API**, as `/agent/v1` is today. Two APIs grow two handlers and two input shapes for one operation, which is the second rulebook 0005 rules out.
- **MCP calling our own REST API over HTTP.** That adds a network hop, a second encoding and a second sign-in to a call that never leaves the process. The one way in is `invoke()`, and an in-process call already goes through it.
- **A policy gate that keeps a handler per client.** It closes the `update_user` hole and still leaves a schema, a default and an audit row per door. That is plan PR 4, not the end state.
- **Services as the core, with the registry only documenting them.** Authorisation stays a convention per function. `updateUser` had no check until #289.
- **A middleware pipeline per operation.** An operation could leave out or reorder a step. The pipeline is fixed and driven by declared data.
- **An external policy engine (OPA or Cedar).** Target rules need data only the app has. 0035 already chose an in-process module.
- **Replacing the registry with tRPC or OpenAPI code generation.** The registry already generates the OpenAPI file, `tools/list` and the tool reference, and MCP needs per-tool guidance those tools do not model.

## 8. Open questions

Spencer settled the wire format (snake_case for every caller), the router merge (one REST API, the only HTTP API), and the twin tools (they merge). These remain open:

1. **Alt text at upload.** Require it on every door (today's token rule) or on none (today's GUI rule)? Either way there is one rule.
2. **The one API's address, aliases and Cloudflare Access.** Recommended: registry paths under `/api/v1` (and `/api/v1/s/<slug>/` for other sites), with `/agent/v1` and the retired twin names kept as aliases for one release. Bearer callers cannot pass Cloudflare Access, so the API path needs the bypass `/agent/*` has today. Browser calls then rest on the session cookie, the CSRF origin check and two-factor sign-in. The other choice is a hostname of its own for the API.
3. **Assistant tasks.** Build the Page types and Brand panels 0012 describes, or drop the task types nothing opens?
4. **Missing screens.** Build Memory, notifications and forgot password in the GUI, or remove the routes and correct the chat text?
5. **Idempotency keys.** Add them for create, mint, invite and publish (plan PR 22), or not at all?

## Consequences

- One place decides. One schema per operation. One audit row per write. Undo is recorded with the write. A new operation cannot ship without a right, an undo kind and an audit record. The browser shows only what the server allows. Merging the six twins makes the tool list shorter. The core `tools/list` is unchanged, and the 128k budget test stays.
- The cost is the plan's pull requests, about twenty, with the 0035 to 0038 steps between them. The GUI changes its bodies to snake_case and its paths to the registry's. About 135 builder route files go. `docs/14-api.md` and the gateway REST docs become one REST reference.
- The risk is a handler that allowed more than its declared right starts refusing when the gate lands (plan PR 4). The role matrix lists every such case first. Merging the routers moves where bearer calls arrive, which is open question 2. Content is the largest change (plan PR 16).
- Who may do what is [0043](0043-access-roles-and-tokens.md). Undo and audit are [0044](0044-undo-and-audit.md). Mail is [0045](0045-mail.md).
- Callers of `/agent/v1` and of the twin names move during the alias period in question 2. Plan PR 21 removes the aliases, one release after PR 8.

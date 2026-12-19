# 0039: One core operations layer, thin clients

- **Status:** Superseded by [0042](0042-one-core-and-ai-parity.md).
- **Date:** 2026-12-15
- **Builds on:** [0005](0005-rollback-and-approval.md) (access is the only rule), [0018](0018-agent-gateway.md) (one operation table), [0029](0029-every-write-undoable.md) (undo), [0033](0033-page-ot-stays-gui-only.md) (page OT stays GUI only), [0035](0035-one-policy-path-and-one-account-per-person.md) (the policy module), [0036](0036-agent-token-lifecycle.md) (token life), [0037](0037-mail-per-site.md) (mail) and [0038](0038-audit-log.md) (the audit log).
- **Would supersede in part, if accepted:** in [0018](0018-agent-gateway.md), the two HTTP doors (an agent REST API at `/agent/v1` beside the builder's `/api/v1`) and the rule that the agent door never reads a cookie, which becomes a rule for each request. Also the 11 December 2026 amendments that give an operation its own GUI handler and input (`allowGui`, `runGui`, `guiInput`) or chat handler and input (`allowChat`, `runChat`, `chatInput`), with the rule that GUI bodies stay camelCase and leave out `reason`. MCP stays as 0018 built it.
- **Evidence:** a December 2026 architecture review of every write path. Finding numbers below (F1 to F10) refer to it. `invoke()` checked no right. Rights were checked in services, handlers and the browser. A publisher's token could raise its owner's role because `update_user` checked `users.manage` only in the GUI handler.

## Context

ADR 0005 says a person, the builder assistant and an agent token reach the same core and are checked the same way. ADR 0018 built one operation table and `invoke()`. ADR 0035 adds one policy module. The review measured this on `main` at `38f767a`, and re-ran it on `61e1113` with the same results:

- `invoke()` checks no right on any path. Rights are checked 263 times in services, handlers and the browser (F2).
- 143 of 170 operations carry two or three handlers, and 123 carry more than one input schema (F3).
- Because the `users.manage` check for `update_user` lived only in the GUI handler, a publisher's token can make its owner an admin over MCP and REST (F1).
- The same operation follows different rules per door (F4). Undo and audit are recorded unevenly (F5). Only 13 of 101 writes have tests across doors (F6).

The cause is structural. The registry gives each client its own handler, so each client's handler can decide. This record makes the operation the unit that decides, once, for every client.

## Decision

### Spencer's decision (15 December 2026)

1. **One core, one way in.** `invoke()` over one operation registry is the only entry point. It validates the input against the operation's schema, authorises the principal (ADR 0035's `authorise()`), executes, and writes undo or audit in the same transaction. Nothing else may reach a service that writes.
2. **One REST API, generated from the registry.** One endpoint per operation, with the same body and the same error shape for every caller. It is the only HTTP API: the builder's `/api/v1` routes and the agent REST door merge into one router, and the GUI-specific handlers are deleted as each area moves.
3. **The GUI, the CLI and any future app are REST clients.** The GUI sends exactly the bodies REST takes, in REST's casing (snake_case).
4. **No separate agents API.** It would contradict ADR 0005, and it is the source of the drift the review measured.
5. **MCP tools are generated from the same registry**, with the same names, schemas and rules. The MCP server runs inside the builder and calls `invoke()` directly with the token's principal. It makes no HTTP request to itself. A remote MCP server, if one is ever needed, is a REST client. The rule is one way in, whether or not there is a network hop.
6. **Enforced by tests.** A test fails when a REST handler or an MCP tool does anything beyond decode, call `invoke()` and encode, and when any write path skips `invoke()`, kit apply and the CLI included.

The sections below are the design that carries this out.

The core tier is three things: operations, the policy module and the domain services. Every business decision is made there. The policy module decides who may, including the access invariants ADR 0035 lists (no site role on an operator, the last operator stays). An operation's code decides what happens and in what order. Domain services hold the rules about data (a live page is taken offline before it is binned; a page with pages inside it cannot be binned). Clients make no decision.

### 1. An operation is one definition

One input schema, one right, one `execute`, one undo kind, one audit record and one result type. Clients differ only in transport.

```ts
// server/services/ops/operation.ts (the shape, not final code)
import type { z } from 'zod'
import type { ServiceCtx } from '../context'
import type { Action, Role } from '../../../shared/roles'
import type { AgentAction, AgentRule } from '../../../shared/agent/rules'
import type { OperationDoc } from './doc'      // today's OperationDoc, unchanged
import type { OperationUndo } from './undo'    // today's union: draft, snapshot or exempt (ADR 0029)

/** How a call arrived: a session cookie on the REST API (gui), a token on the REST API (rest), MCP, the assistant, or no person (system). Section 4 maps it to ADR 0038's channel. */
export type Channel = 'gui' | 'chat' | 'rest' | 'mcp' | 'system'

/** Who is calling. Only the policy module builds one (resolvePrincipal, ADR 0035). */
export interface Principal {
  identityId: string | null              // null only for the system principal
  siteId: string
  storedRole: Role                       // the membership role, kept for an operator too (ADR 0035)
  operator: boolean
  narrowing: readonly Narrowing[]        // can only take rights away
  channel: Channel
  token?: { id: string; name: string }   // never the secret or its prefix (ADR 0036, ADR 0038)
  sessionId?: string                     // a builder assistant session
}

/** How a principal is narrower than the person. Read by the policy module only. */
export type Narrowing =
  | { kind: 'token'; tokenId: string; access: 'read' | 'draft'; deny: readonly AgentRule[]; siteIds: readonly string[] | null }
  | { kind: 'chat_focus'; sessionId: string; target: { type: 'page' | 'template' | 'brand' | 'media'; id: string } }

/** What a token's scoped deny rule is compared with (shared/agent/rules.ts). */
export type ScopedTarget = { type: 'page'; id: string } | { type: 'site_part'; id: string }

/** The one right an operation needs. */
export type Right =
  | { action: Action }     // a rung of the ladder, from ACTIONS in shared/roles.ts
  | { self: true }         // only the caller's own rows: their notifications, their own memory notes
  | { public: true }       // no right: list_ops, describe_op

/** Rules about the target. A closed list: a new kind goes into the policy module, never into a handler. */
export type TargetRule<I> =
  | { rule: 'requires'; action: Action; when: (input: I) => boolean }           // a right that depends on the input (the page bin needs page.restoreFromBin)
  | { rule: 'role_ceiling'; person: (input: I) => string }                      // the target's role is at most the caller's; only an operator acts on an operator
  | { rule: 'not_self'; person: (input: I) => string }
  | { rule: 'operator_only'; when?: (input: I) => boolean }                     // the operator flag, confirming a domain, create_site
  | { rule: 'owner_or'; action: Action; owner: (ctx: ServiceCtx, input: I) => string | null }  // the maker, or someone with the right
  | { rule: 'token_reach'; sites: (input: I) => readonly string[] | null }      // ADR 0031: the caller covers every site the token reaches
  | { rule: 'deny_scope'; action: AgentAction; target: (ctx: ServiceCtx, input: I) => ScopedTarget }  // a token's deny rules scoped to pages or parts
  | { rule: 'invariant'; name: 'no_role_on_operator' | 'keeps_an_operator'; person: (input: I) => string }  // ADR 0035 rule 3: holds for operators too

export interface CallContext {
  op: string
  principal: Principal
  reason: string | null                  // the agent's stated reason; null from the GUI
  requestId: string
  idempotencyKey?: string
}

/** What an operation's code sees. It may read call.principal.identityId. It never reads a role or the operator flag. */
export interface OpCtx extends ServiceCtx {
  readonly call: CallContext
  /** For targets found while running, such as a replace across many pages. Throws the policy's refusal. */
  requireTarget(target: ScopedTarget, action: AgentAction): void
}

/** A write's outcome. `changes` feeds the audit row and holds only names listed in `audit.fields` (ADR 0038). */
export interface Executed<O> {
  result: O
  changes?: Readonly<Record<string, { before: unknown; after: unknown }>>
}

interface Common<I extends z.ZodType, O> {
  name: string
  aliases?: readonly string[]
  input: I                                 // the one schema; every door parses with it; wire names are snake_case
  right: Right
  targets?: readonly TargetRule<z.output<I>>[]
  denyAction?: AgentAction                 // what a token's owner can close with a deny rule
  surfaces?: { only: readonly Channel[]; adr: string }   // a limit needs an ADR (ADR 0033)
  redact?: readonly { path: string; on: readonly Channel[]; as: 'origin' | 'omit' }[]   // the alert address for agents (ADR 0005)
  budget?: 'publish'                       // counts against a token's publish limits
  doc: OperationDoc
}

export type ReadOperation<I extends z.ZodType, O> = Common<I, O> & {
  level: 'read'
  execute(ctx: OpCtx, input: z.output<I>): O | Promise<O>
}

export type WriteOperation<I extends z.ZodType, O> = Common<I, O> & {
  level: 'draft' | 'decide' | 'manage'
  undo: OperationUndo
  audit: { event: string; target(input: z.output<I>, result: O): { type: string; id: string }; fields: readonly string[] }
} & (
  | { execute(ctx: OpCtx, input: z.output<I>): Executed<O> }                 // runs inside one transaction
  | {
      prepare(ctx: OpCtx, input: z.output<I>): Promise<unknown>               // network and files, no database writes
      commit(ctx: OpCtx, input: z.output<I>, prepared: unknown): Executed<O>  // then one transaction
    }
)

export type Operation<I extends z.ZodType = z.ZodType, O = unknown> = ReadOperation<I, O> | WriteOperation<I, O>
export declare function defineOperation<I extends z.ZodType, O>(op: Operation<I, O>): Operation<I, O>
```

```ts
// server/services/policy/index.ts (ADR 0035)
export declare function resolvePrincipal(install: Database, identityId: string, siteId: string, channel: Channel, narrowing?: readonly Narrowing[]): Principal | null
export type Decision = { ok: true } | { ok: false; error: AppError }   // forbidden, rule_denied, agent_paused, rate_limited or invalid_state
export declare function authorise(ctx: ServiceCtx, principal: Principal, op: Operation, input?: unknown): Decision
/** The actions this principal holds, from can() only. The browser gets this list. list_ops and tools/list keep the operations whose declared action is in it. */
export declare function capabilities(principal: Principal): readonly string[]

// server/services/ops/invoke.ts
export interface CallMeta { reason?: string; requestId?: string; idempotencyKey?: string }
export declare function invoke(ctx: ServiceCtx, principal: Principal, name: string, raw: unknown, meta?: CallMeta): unknown
/** The typed form, for the assistant, MCP, bootstrap tools and tests. The same pipeline. */
export declare function call<I extends z.ZodType, O>(ctx: ServiceCtx, principal: Principal, op: Operation<I, O>, input: z.input<I>, meta?: CallMeta): O | Promise<O>
```

When two clients need different inputs, they are two operations, both on every door. For example, the builder's whole-document save becomes `replace_brand` (a document and a base revision), beside `edit_brand` (`set` and `unset`).

### 2. `invoke()` is the only pipeline

1. Find the operation by name or alias. If it is unknown, or not on the surface of `principal.channel`, the answer is `not_found`.
2. Validate `raw` against `op.input`. Failure is `validation_failed`.
3. Call `authorise(ctx, principal, op, input)`, in ADR 0035's order: the identity is active and has a membership (or is an operator); narrowing (a read-only token on a write, deny rules, the site list, pause, the token's rate budget, chat focus); the access invariants, which bind operators too; the operator flag; the ladder; the target rules. A refusal comes before any lookup or write, so a refused caller learns nothing about the target.
4. A read runs `execute`. A write runs in one transaction: capture the snapshot (snapshot undo), run `execute` (or `commit`, after `prepare` has finished outside the transaction), record undo, and write the audit row from `ctx.call` and `op.audit`.
5. Apply `redact` for the channel and return the result. The adapter encodes it.

Today's token-only steps (read-only tokens, rate limits, deny rules, auto-pause after blocked calls) move into step 3 as narrowing. They apply to every channel that carries that narrowing. The GUI and the assistant get the same steps with no narrowing, or with chat focus.

### 3. The principal and the policy module

This is ADR 0035's module, with no second one. `resolvePrincipal` merges the two `Principal` types and `ActingAs`, and keeps the stored role beside the operator flag. `authorise` is the one decision, in ADR 0035's order. `capabilities` returns the actions the person holds: one derivation from `can()`, no second table. The browser gets that list. The operation set for `list_ops` and `tools/list` is derived from the same actions through each op's declared action, which replaces `canCallOperation`, `canCallAsActor` and the hand-kept `operationRight` table. Item rules are `affordances`. The GUI's routes enforce actions today, and not every right the GUI needs is an operation. `ACTIONS` in `shared/roles.ts` stays as data.

### 4. The call context

`invoke()` gives the operation `ctx.call`: the operation name, the principal (with its channel and token), the reason and a request id. `audit()` reads the channel, token, operation and reason from it, so every row written during a call carries them without each service passing them. `ActingAs` loses `agent` and `aiSessionId`. `Via`, `viaOf`, `PrincipalVia` and the audit `actorType` become the one `Channel`.

ADR 0038's channel names the credential, and the audit row derives it from the call: `gui` stays `gui`, `chat` becomes `ai`, `rest` and `mcp` become `token` (or `oauth` for an external login, as in the ADR 0035 notes), and `system` stays `system`. The door itself goes in the row's details. The CLI signs in with a token, so its calls are `token` rows.

### 5. Clients are adapters

| Adapter | How it reaches `invoke()` | Principal | It may | It may not |
| --- | --- | --- | --- | --- |
| The REST API (the one HTTP router) | one generic handler: an endpoint per operation, from the operation's `method` and `path` | from a bearer token, or from the session cookie with the CSRF origin check; never both on one request | decode JSON or a multipart body and URL parameters into the input; encode the result or the error | declare a schema for business fields; call `can()`; read a role or the operator flag; touch the database; pick defaults |
| MCP (`/agent/mcp`) | in process, with tools generated from the registry | `resolvePrincipal(…, 'mcp', [token])` | frame JSON-RPC; build `tools/list` and `list_ops` from the operations whose declared action is in `capabilities()`; add the untrusted-content notice | the same, and make an HTTP request to the builder |
| The builder assistant | in process | `resolvePrincipal(…, 'chat', [chat_focus])` | resolve aliases from the operations; fill the bound target's id from the session | the same |
| Bootstrap tools (install, seed, demo golden) | in process, with the `system` principal | `system` | build a database before the builder runs | write through a service directly |
| Jobs | – | `system` | run effects an operation queued, such as the publish job, as services | offer a way into an operation that skips `invoke()` |

Everything else is a REST client. The GUI (`app/`) calls the REST API with its session, renders, and shows controls from `capabilities` and from each item's `affordances`. It never imports `can` or reads the operator flag to decide. The CLI and any future app call the same API with a token. File-level tools that call no service, such as backup restore and the migrations, run with the builder stopped and stay on an allowlist.

The only other HTTP endpoints are transport the registry cannot carry: sign-in and its steps, binary file streaming, OAuth callbacks, the assistant's event stream and health (today's `server/api/v1/ALLOWLIST.md`). The MCP endpoint is MCP, not a second API.

There is one wire format, REST's: every caller sends the same snake_case JSON. Read results carry `affordances` for rules about one item, computed in the core. For example, a page reports `{ take_offline: true, delete: { ok: false, why: 'Take it offline first.' } }`, so the browser can say why without deciding.

### 6. Module layout

```
server/services/ops/                  defineOperation, invoke, call, the registry and the call context
server/services/ops/<area>.ts         one area's operations: pages, sections, nav, media, brand, page types, publish,
                                      people, tokens, sites, settings, mail, backups, domains, plugins and the rest
server/services/policy/               ADR 0035: resolvePrincipal, authorise, capabilities, target rules, narrowing
server/services/people/               ADR 0035: identities, memberships, invites, deactivation
server/services/tokens/               ADR 0036: mint, expiry, revoke, pause on promotion, authenticate
server/services/mail/                 ADR 0037: the site's mailer, then the install's
server/services/audit/                ADR 0038: audit(), the field allowlist, retention
server/services/*.ts                  domain services: rules about data and storage. No can(), no operator flag, no client code
server/adapters/{rest,mcp,chat}/      transport code. The Nitro files in server/api and server/routes call it
app/, scripts/                        REST clients; scripts/ keeps a short allowlist of bootstrap and file-level tools
```

`server/services/agent/` holds the registry today, mixed with token code, GUI handlers and door plumbing. Its files move as each area is rewritten. There is no rename-only pull request.

### 7. Rules that keep it this way

| Rule | Check | Where |
| --- | --- | --- |
| `invoke()` authorises every call | Every operation, called by a principal without its right on every door it is on, returns `forbidden` before any lookup or write | `tests/architecture/role-matrix.test.ts` |
| The same answer on every door | Every operation, for a publisher, an editor, an admin and an operator (a person and a token of each), gives the same allow or deny on every door it is on, and agrees with `capabilities()` on rights that do not depend on the target | the same file |
| One definition per operation | A registry walk: one input schema, one `execute` (or `prepare` and `commit`), a declared `right`; writes declare `undo` and `audit`; a surface limit names an ADR; each documented example parses | `tests/architecture/registry.test.ts` |
| Only the policy module decides | Only `server/services/policy/**` imports `can`, `canOnSite` or `ACTIONS`, or reads `isOperator`, `platform_operator`, `operator` or `storedRole` in a condition | `tests/architecture/boundaries.test.ts` |
| One HTTP API | The only route files under `server/api/**` and `server/routes/**` are the generated REST router, the MCP endpoint and the transport allowlist | the same file |
| REST handlers and MCP tools only decode, call and encode | The REST router and the MCP tool handler call `invoke()` once per request. They, `server/middleware/**`, `server/adapters/**` and `app/**` import nothing from `server/db/**`, `drizzle-orm` or the domain services, call no `.prepare(`, and import `zod` only for transport envelopes | the same file |
| No write path skips `invoke()` | Code outside `server/services/**` imports nothing from it but `server/services/ops`. `scripts/**` imports nothing from the server except the bootstrap tools and the file-level allowlist. Kit apply (`server/services/kits/apply.ts`) composes operations through `invoke()` and imports no service that writes | the same file |
| One audit writer | Only `server/services/audit/**` inserts into `audit_events` (ADR 0038) | the same file |

Today's offenders are listed in each test with their count, and the count may only go down. `tests/api-v1-thin-adapters.test.ts` folds into the boundaries test. No lint tool is added: the repository already enforces its rules with tests that read the source.

### 8. What does not change

- Page OT stays GUI only (ADR 0033). It is declared as a surface limit that names its ADR.
- An assistant session stays bound to one target (ADR 0012). The binding becomes chat-focus narrowing in the policy module.
- Token deny rules, rate limits and auto-pause stay (ADR 0018). They are narrowing.
- Undo kinds and exemptions stay as ADR 0029 has them. Undo is now recorded in the write's transaction.
- The operation docs, hints and the error catalogue stay (ADR 0018). The untrusted-content notice is MCP framing.
- Content is validated in the domain service, as now (`applyPageOps` and the block schemas, ADR 0010).

## Alternatives considered

**A. Add the policy gate and keep a handler per client.** This is ADR 0035 step 2 on its own. It closes F1 and makes `invoke()` decide rights. It leaves 123 operations with two or three schemas, defaults chosen per door (token expiry), output rules per door (the alert address), audit rows per door and three handler signatures. Each is a place for the doors to drift again. It is PR 4 of the plan, not the end state.

**B. Make the services the core.** Each service function authorises itself, clients call services, and the registry only documents and lists. That is how ADR 0005 first described the core. It loses because authorisation stays a convention per function: the services already make 136 checks, and `updateUser` still had none. Undo capture, audit fields, transactions, rate limits and narrowing would be repeated in every function. Discovery would still need its own copy of the rights, which is how `operationRight` drifted.

**C. A middleware pipeline per operation (a command bus).** Each operation lists its middleware: validate, authorise, transaction, audit. It is more flexible than a fixed pipeline, and that flexibility is the problem. An operation can leave out or reorder a step, so the order becomes a property of each operation. A fixed pipeline driven by declared data covers every operation the registry has.

**D. An external policy engine at the edge (OPA or Cedar).** Policy is written in its own language and evaluated before the app sees the request. Target rules need data only the app has (memberships, roles, who made a link, which sites a token reaches), so either the engine reads the database or the app sends it everything. ADR 0035 already chose an in-process module. One SQLite process gains nothing from a second runtime.

**E. Replace the registry with tRPC or OpenAPI code generation.** End-to-end types would remove the casts. But the registry already generates the OpenAPI file, MCP `tools/list` and the tool reference, and MCP needs guidance per tool (when to use it, when not, hints) that those tools do not model. A typed `defineOperation` and `call()` give the same type safety without a rewrite.

**F. A separate agents API.** A REST API for agents beside the builder's, as `/agent/v1` is today. Two APIs grow two sets of handlers and two input shapes for one operation, which is the second rulebook ADR 0005 rules out. The review measured what that produces: 123 operations with two or more schemas, the `update_user` check on one door only, and the alert address hidden on one route but not the other (F1, F3, F4).

**G. MCP calling the builder's own REST API over HTTP.** The MCP server would be a REST client of the process it runs in. That adds a network hop, a second encoding and a second sign-in to a call that never leaves the process, and the token would have to be sent again or replaced by an internal credential. It buys nothing the rule needs: the one way in is `invoke()`, and an in-process call already goes through it. A remote MCP server, if one is ever needed, is a REST client.

## Consequences

- **Good.** One place decides. One schema per operation. One audit row per write. Undo is recorded with the write. A new operation cannot ship without a right, an undo kind and an audit record. The browser shows only what the server allows. Agents see fewer tools, because the six twin reads merge.
- **Cost.** About twenty pull requests (the review's plan), with ADR 0035 to 0038 steps between them. The GUI changes its request bodies to snake_case and its paths to the registry's. About 135 builder route files go. `docs/14-api.md` and the gateway REST docs become one REST reference. Callers of `/agent/v1` and of the twin tools move to the new paths and names, so an alias period is needed (open question 2).
- **Risk.** A handler that allowed more than its declared right starts refusing when the gate lands (PR 4). The role matrix lists every such case first. Merging the routers moves where bearer calls arrive, which touches the Cloudflare Access bypass (open question 2). The content area is the largest change.
- **Agent context.** The core `tools/list` is unchanged. Merging twins makes the full tool list shorter. The 128k budget test stays.

## Migration

The order is: close the `update_user` hole (#288); delete dead code; add the role matrix; make `invoke()` call `authorise()`; add the boundary ratchets; add the call context; put the write, undo and audit in one transaction; implement ADR 0038; merge the two HTTP routers into the one REST API; then rewrite one area at a time, people and access first and content last, deleting each area's GUI routes and handlers, with ADR 0035 steps 3 to 5, ADR 0036 and ADR 0037 between them; then capabilities in the browser, kit apply through `invoke()`, the CLI as a REST client, and retiring the old paths. Idempotency keys are optional at the end.

## Open questions for Spencer

Spencer's decision settled the wire format (REST's snake_case for every caller), the router merge (one REST API, the only HTTP API), and the GUI-shaped twin tools (the GUI uses the same operations, so the twins merge). These remain:

1. **Alt text at upload.** Require it on every door (today's agent rule) or on none (today's GUI rule)? Either way there is one rule.
2. **The one API's address, aliases and Cloudflare Access.** Recommended: the registry paths under `/api/v1` (and `/api/v1/s/<slug>/` for other sites), with the `/agent/v1` paths and the retired twin tool names kept as aliases for one release. Bearer callers cannot pass Cloudflare Access, so the API path needs the bypass `/agent/*` has today (`server/middleware/00.access.ts`). Browser calls then rest on the session cookie, the CSRF origin check and two-factor sign-in, as on an install without Access (ADR 0007). The other choice is a hostname of its own for the API, which ADR 0018 already allows for the gateway.
3. **Assistant tasks.** Build the Page types and Brand panels ADR 0012 promises, or drop the four task types nothing opens and amend ADR 0012?
4. **Missing screens.** Build Memory, notifications and forgot password in the GUI, or remove the routes and correct the chat text?
5. **Idempotency keys.** Add them for create, mint, invite and publish (plan PR 22), or not at all?

## Amendment, 16 December 2026

Open question 2, and the risk note about the Cloudflare Access bypass, are settled by [ADR 0042](0042-one-core-and-ai-parity.md), amendment 16 December 2026: the token door stays at `/agent/*`, `/api/v1` is cookie-only, and Access is optional.

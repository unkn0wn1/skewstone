// Roles and what each may do. Checked on the server for every route. See docs/04-gui.md#roles.
//
// Access is the only rule (ADR 0005, amended 2 Dec 2026). If a principal can see and edit a thing, it can draft AND
// publish it: there is no separate publish permission, no approver step, and no difference between a person, the
// AI assistant or an agent token. They all reach the same core services, which call `can` with the user's own actor.
//
// The ladder (Spencer, 2 Dec 2026; renamed 18 Dec 2026; ADR 0005, 0007, docs/04-gui.md): Operator (the flag, god mode) >
// Admin > Designer > Publisher. Designer = everything except settings (the look of the site, brand, plugins including
// install, page types, forms and embeds, deleting media, publish history, and content). Admin = all of that plus
// settings (users, domain, integrations, tokens, rollback, and the rest). Approver is gone: migration 0010 made every
// approver an admin. The role value was `editor` until 18 Dec 2026 (install migration 0006).
// Publishers may change menu items, banner text and footer words (`sitePart.content`). The look stays `sitePart.edit`.
// Section CSS is `block.css`, the same rung as the brand.

/** The content roles, a ladder. Each one is a person who works on the site. */
export const ROLES = ['publisher', 'designer', 'admin'] as const

/**
 * The role of an operator-only account (a hosting partner or the owner): no site role at all, rank 0.
 * It is only valid together with the operator flag, which carries every right (below).
 */
export const NO_CONTENT_ROLE = 'none' as const
export const ROLES_WITH_NONE = [...ROLES, NO_CONTENT_ROLE] as const
export type Role = (typeof ROLES_WITH_NONE)[number]

/**
 * A role read from a site file or install.db written before 18 Dec 2026.
 * New input does not accept `editor`. Callers that copy an old file use this so the row still loads.
 */
export function roleFromStored(role: string): string {
  return role === 'editor' ? 'designer' : role
}

const RANK: Record<Role, number> = { none: 0, publisher: 1, designer: 2, admin: 3 }

export interface Actor {
  id: string
  role: Role
  isOperator: boolean
}

export function atLeast(role: Role, min: Role): boolean {
  return RANK[role] >= RANK[min]
}

/** Minimum role per action. An operator passes every one of them (see `can`). */
const ACTIONS = {
  'page.read': 'publisher',
  'page.edit': 'publisher',
  /** Taking a page offline is a publish, so it is the same right as editing the page. */
  'page.unpublish': 'publisher',
  /** Whoever can edit a page deletes it and restores it from the bin (Spencer, 2 Dec 2026). */
  'page.restoreFromBin': 'publisher',
  'media.upload': 'publisher',
  'media.delete': 'designer',
  /** The publish log (who published what). */
  'review.read': 'designer',
  /** Make a read-only preview link to a page draft for someone with no sign-in (G12). Whoever can edit the page. */
  'preview.share': 'publisher',
  /**
   * Words on a site part: menu items, the banner message, link and on/off, and the footer’s words and contact details.
   * The look of those parts is `sitePart.edit`.
   */
  'sitePart.content': 'publisher',
  /** Header, colours, layout, logo placement on a part, variants, and adding or deleting site parts. */
  'sitePart.edit': 'designer',
  'embed.read': 'publisher',
  'embed.manage': 'designer',
  'redirect.manage': 'admin',
  'release.read': 'admin',
  'template.read': 'publisher',
  'template.edit': 'designer',
  /** A plugin's settings and its site CSS. */
  'plugin.configure': 'designer',
  /** Install, approve or reject, turn on or off, uninstall, remove data (Spencer, 2 Dec 2026, 18:34 BKK). */
  'plugin.install': 'designer',
  'brand.edit': 'designer',
  /** Custom CSS on one section. The brand pack stays `brand.edit`. */
  'block.css': 'designer',
  'users.manage': 'admin',
  'settings.manage': 'admin',
  /** Liquid Glass on the published site: the site toggle and each type's on/off and tint (ADR 0027). */
  'glass.manage': 'admin',
  'site.rollback': 'admin',
  'audit.read': 'admin',
  'memory.site': 'admin',
} as const satisfies Record<string, Role>

const OPERATOR_ACTIONS = {
  'system.read': { admin: false },
  /** Install-wide writes (OIDC providers, required-SSO domains). Operator only. */
  'system.write': { admin: false },
  'backups.manage': { admin: false },
  'secrets.write': { admin: true },
  'site.create': { admin: false },
  'domain.confirm': { admin: false },
  'plugin.approve': { admin: false },
  'operator.manage': { admin: false },
} as const

export type Action = keyof typeof ACTIONS | keyof typeof OPERATOR_ACTIONS

export const ACTION_NAMES = [...Object.keys(ACTIONS), ...Object.keys(OPERATOR_ACTIONS)] as Action[]

/**
 * The operator flag is god mode (ADR 0007, amended 2 Dec 2026): every action, content included, with any site
 * role or none. Only an operator can set or clear the flag (services/users.ts), so it cannot be reached by promotion.
 */
export function can(actor: Pick<Actor, 'role' | 'isOperator'>, action: Action): boolean {
  if (actor.isOperator) return true
  if (action in OPERATOR_ACTIONS) {
    const rule = OPERATOR_ACTIONS[action as keyof typeof OPERATOR_ACTIONS]
    return rule.admin && actor.role === 'admin'
  }
  return atLeast(actor.role, ACTIONS[action as keyof typeof ACTIONS])
}

/** The role to compare against a ladder: an operator counts as an admin, whatever role they hold. */
export function effectiveRole(user: Pick<Actor, 'role' | 'isOperator'>): Role {
  return user.isOperator ? 'admin' : user.role
}

/** The actor for a signed-in person, built the one way so a role comparison and `can` agree. */
export function actorOf(user: { id: string; role: Role; isOperator: boolean }): Actor {
  return { id: user.id, role: effectiveRole(user), isOperator: user.isOperator }
}

/** A signed-in person across the install (ADR 0021): who they are and whether they hold the platform operator flag. */
export interface Principal {
  identityId: string
  platformOperator: boolean
}

/**
 * Multisite (ADR 0021, ADR 0025 stage 3): may this person do `action` on a site, given their membership there?
 * A platform operator may do everything on every site with no membership. Anyone else needs an active membership,
 * and its role is compared exactly as `can` does for one site.
 */
export function canOnSite(principal: Principal, membership: { role: Exclude<Role, 'none'> } | null, action: Action): boolean {
  if (principal.platformOperator) return true
  if (!membership) return false
  return can({ role: membership.role, isOperator: false }, action)
}

// MCP entries for the people and token operations. The run throws: invoke() uses defineOperation.
import { z } from 'zod'
import { ROLES_WITH_NONE } from '../../../shared/roles'
import { reason } from './schemas'
import { exemptUndo } from './undo'

const ident = (what: string, example: string) => z.string().trim().min(1).max(80).meta({ description: what, examples: [example] })
const none = z.object({}).strict()

function stub(name: string): never {
  throw new Error(`${name} runs through defineOperation.`)
}

export const PEOPLE_OPERATIONS = [
  {
    name: 'list_people',
    level: 'read' as const,
    action: 'manage_users' as const,
    method: 'GET' as const,
    path: '/manage/people',
    input: none,
    run: () => stub('list_people'),
    doc: {
      summary: 'List people across the sites you may see.',
      what: 'Operators see every identity and every membership. A site admin sees people on sites they administer, and only those memberships. A token cuts the list to its site_ids.',
      useWhen: ['You need the people directory, not one site\'s Users list (list_users).'],
      dontUseWhen: ['You only need this site (list_users).'],
      before: [],
      effect: 'Reads. Changes nothing.',
      returns: '`people` and `sites`.',
      example: { input: {}, note: 'The owner asked who is on the install.' },
    },
  },
  {
    name: 'get_person',
    level: 'read' as const,
    action: 'manage_users' as const,
    method: 'GET' as const,
    path: '/manage/people/get',
    input: z.object({ identity_id: ident('The person id from list_people.', 'usr_01K') }).strict(),
    run: () => stub('get_person'),
    doc: {
      summary: 'One person, cut to the sites you may see.',
      what: 'Same cut as list_people. A person you cannot see is not found.',
      useWhen: ['You have a person id and need their memberships.'],
      dontUseWhen: ['You need the whole directory (list_people).'],
      before: ['list_people'],
      effect: 'Reads. Changes nothing.',
      returns: '`person` and `sites`.',
      example: { input: { identity_id: 'usr_01K' }, note: 'The owner asked about this person.' },
    },
  },
  {
    name: 'update_membership',
    level: 'manage' as const,
    action: 'manage_users' as const,
    method: 'POST' as const,
    path: '/manage/people/membership',
    input: z.object({
      identity_id: ident('The person id from list_people.', 'usr_01K'),
      site_id: ident('The site id.', 'site_01K'),
      role: z.enum(ROLES_WITH_NONE).optional(),
      status: z.enum(['active', 'removed']).optional(),
      is_operator: z.boolean().optional(),
      override_site_disable: z.boolean().optional().meta({ description: 'Required to put back a membership an admin disabled.' }),
      reason,
    }).strict(),
    undo: exemptUndo('Access settings (users, roles, the operator flag, invites and tokens) are not undone; they are recorded in the audit log.'),
    run: () => stub('update_membership'),
    doc: {
      summary: 'Change a person\'s membership on a named site, or the operator flag.',
      what: 'Adds them, changes the level, disables them on that site, or puts the membership back. Putting back a disable needs override_site_disable: true. A site role is refused while the operator flag is on. A pinned token may only name a site in its list, and cannot set the operator flag.',
      useWhen: ['The person asked to change someone\'s access on a named site.'],
      dontUseWhen: ['You want the per-site tool on the door site (update_user).'],
      before: ['list_people'],
      effect: 'LIVE. Applies at once.',
      returns: '`person`.',
      example: { input: { identity_id: 'usr_01K', site_id: 'site_01K', role: 'designer', reason: 'The owner asked to make Sam a designer.' }, note: 'The owner asked for this.' },
    },
  },
  {
    name: 'deactivate_account',
    level: 'manage' as const,
    action: 'operator' as const,
    method: 'POST' as const,
    path: '/manage/people/deactivate',
    input: z.object({ identity_id: ident('The person id from list_people.', 'usr_01K'), reason }).strict(),
    undo: exemptUndo('Access settings (users, roles, the operator flag, invites and tokens) are not undone; they are recorded in the audit log.'),
    run: () => stub('deactivate_account'),
    doc: {
      summary: 'Operator only: deactivate the account, end every session, and pause every token they own.',
      what: 'The last operator cannot be deactivated. A pinned token cannot do this. Reactivate does not resume the tokens.',
      useWhen: ['An operator asked to close the account everywhere.'],
      dontUseWhen: ['You only want to remove them from one site (update_membership status removed).'],
      before: ['list_people'],
      effect: 'LIVE. Sessions end and tokens pause at once.',
      returns: '`person`.',
      example: { input: { identity_id: 'usr_01K', reason: 'The owner asked to deactivate this account.' }, note: 'The owner asked for this.' },
    },
  },
  {
    name: 'reactivate_account',
    level: 'manage' as const,
    action: 'operator' as const,
    method: 'POST' as const,
    path: '/manage/people/reactivate',
    input: z.object({ identity_id: ident('The person id from list_people.', 'usr_01K'), reason }).strict(),
    undo: exemptUndo('Access settings (users, roles, the operator flag, invites and tokens) are not undone; they are recorded in the audit log.'),
    run: () => stub('reactivate_account'),
    doc: {
      summary: 'Operator only: reactivate a deactivated account. Tokens stay paused.',
      what: 'Sets the identity back to active. Tokens paused by the deactivation stay paused until someone resumes or replaces them.',
      useWhen: ['An operator asked to let this person sign in again.'],
      dontUseWhen: ['You want to resume a token (update_token).'],
      before: ['list_people'],
      effect: 'LIVE. They can sign in again. Tokens stay paused.',
      returns: '`person`.',
      example: { input: { identity_id: 'usr_01K', reason: 'The owner asked to reactivate this account.' }, note: 'The owner asked for this.' },
    },
  },
  {
    name: 'list_all_tokens',
    level: 'read' as const,
    action: 'operator' as const,
    method: 'GET' as const,
    path: '/manage/tokens/all',
    input: none,
    run: () => stub('list_all_tokens'),
    doc: {
      summary: 'Operator only: tokens across sites, including app connections.',
      what: 'Name, owner, sites, access, status, last used, and for an app connection the client name and redirect domain. A pinned token sees tokens whose sites intersect the pin, plus unpinned tokens owned by someone visible on those sites. list_tokens stays the door site.',
      useWhen: ['An operator asked which tokens exist across the install.'],
      dontUseWhen: ['You want this site\'s tokens (list_tokens).'],
      before: [],
      effect: 'Reads. Changes nothing.',
      returns: '`tokens`.',
      example: { input: {}, note: 'The owner asked which tokens exist.' },
    },
  },
]

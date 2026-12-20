// MCP entries for the install mailer. The run throws: invoke() uses defineOperation.
import { z } from 'zod'
import { reason } from './schemas'
import { exemptUndo } from './undo'

const none = z.object({}).strict()
const email = z.string().trim().toLowerCase().max(254).nullable()

function stub(name: string): never {
  throw new Error(`${name} runs through defineOperation.`)
}

export const MAIL_OPERATIONS = [
  {
    name: 'get_install_mail',
    level: 'read' as const,
    action: 'operator' as const,
    method: 'GET' as const,
    path: '/manage/install/mail',
    input: none,
    run: () => stub('get_install_mail'),
    doc: {
      summary: 'Operator only: the install mailer.',
      what: 'From, reply-to, Google account, client secret set, the Google redirect URI to copy, and the optional Workspace domain. Secrets stay hidden. A pinned token cannot.',
      useWhen: ['An operator asks how install mail is set up.'],
      dontUseWhen: ['This site\'s mail (get_settings).'],
      before: [],
      effect: 'Reads. Changes nothing.',
      returns: '`transport`, `googleConnected`, `googleAccount`, `from`, `replyTo`, `googleClientId`, `clientSecretSet`, `googleRedirectUri`, `googleWorkspaceDomain`, `affordances`.',
      example: { input: {}, note: 'The owner asked how install mail is set up.' },
    },
  },
  {
    name: 'update_install_mail',
    level: 'manage' as const,
    action: 'operator' as const,
    method: 'POST' as const,
    path: '/manage/install/mail/update',
    input: z.object({
      from: email.optional(),
      reply_to: email.optional(),
      google_client_id: z.string().trim().max(200).nullable().optional(),
      google_client_secret: z.string().trim().min(1).max(4000).optional(),
      google_workspace_domain: z.string().trim().toLowerCase().max(253).nullable().optional(),
      disconnect: z.boolean().optional(),
      reason,
    }).strict(),
    undo: exemptUndo('Mail settings are a credential and a user-level switch.'),
    run: () => stub('update_install_mail'),
    doc: {
      summary: 'Operator only: change the install mailer.',
      what: 'From, reply-to, client id, write-only secret, Workspace domain, or disconnect. A pinned token cannot.',
      useWhen: ['An operator asked to change install mail.'],
      dontUseWhen: ['This site\'s mailer (update_settings).'],
      before: ['get_install_mail'],
      effect: 'LIVE. Saved at once.',
      returns: 'The same fields as get_install_mail.',
      example: { input: { from: 'hello@example.org', reason: 'The owner asked to set the install from address.' }, note: 'The owner asked for this.' },
    },
  },
  {
    name: 'send_install_mail_test',
    level: 'manage' as const,
    action: 'operator' as const,
    method: 'POST' as const,
    path: '/manage/install/mail/test',
    input: z.object({ to: z.string().trim().toLowerCase().max(254).optional(), reason }).strict(),
    undo: exemptUndo('External side effect: sending mail cannot be recalled.'),
    run: () => stub('send_install_mail_test'),
    doc: {
      summary: 'Operator only: test the install mailer.',
      what: 'Sends the test message through the install mailer. A pinned token cannot.',
      useWhen: ['An operator wants to confirm install mail works.'],
      dontUseWhen: ['This site\'s mailer (send_test_email).'],
      before: ['get_install_mail'],
      effect: 'Sends one email now.',
      returns: '`sent`, `to`.',
      example: { input: { reason: 'The owner asked to check install mail.' }, note: 'The owner asked for this.' },
    },
  },
  {
    name: 'start_install_mail_connect',
    level: 'manage' as const,
    action: 'operator' as const,
    method: 'POST' as const,
    path: '/manage/install/mail/google/start',
    input: z.object({ reason }).strict(),
    undo: exemptUndo('Starts external OAuth; nothing is stored until a person completes sign-in.'),
    run: () => stub('start_install_mail_connect'),
    doc: {
      summary: 'Operator only: connect Google for the install mailer.',
      what: 'Returns a Google sign-in address. The callback writes install.db. A pinned token cannot.',
      useWhen: ['An operator asked to connect Google for install mail.'],
      dontUseWhen: ['This site\'s Google connection (start_google_mail_connect).'],
      before: ['update_install_mail'],
      effect: 'Nothing changes until a person completes the sign-in.',
      returns: '`url` for the person to open.',
      example: { input: { reason: 'The owner asked to connect Google for the install.' }, note: 'The owner asked for this.' },
    },
  },
]

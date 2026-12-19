import { z } from 'zod'
import { checkInvite } from '../../../../services/auth'
import { checkSiteInvite, inviteCheckPasswordAllowed } from '../../../../services/multisite/invites'
import { useMultisite } from '../../../../services/multisite/state'
import { defineApi, parseBody } from '../../../../utils/api'

const schema = z.object({ token: z.string().min(1).max(200) })

// Does this invite link still work? Reads only: the link is not used up. Answers like accept does for a dead link.
export default defineApi(async (event, ctx) => {
  const { token } = await parseBody(event, schema)
  const ms = useMultisite()
  if (!(ms && checkSiteInvite(ms.install, token))) checkInvite(ctx, token)
  return { valid: true as const, passwordAllowed: inviteCheckPasswordAllowed(ctx, token) }
})

import { z } from 'zod'
import { acceptInviteAsync } from '../../../../services/auth'
import { acceptSiteInviteAsync } from '../../../../services/multisite/invites'
import { refreshPerson } from '../../../../services/multisite/refresh-person'
import { useMultisite } from '../../../../services/multisite/state'
import { defineApi, parseBody } from '../../../../utils/api'

const schema = z.object({ token: z.string().min(10).max(200), name: z.string().trim().min(1).max(100), password: z.string().max(200) })

export default defineApi(async (event, ctx) => {
  const input = await parseBody(event, schema)
  // Every invite token lives in install.db. Accepting it turns the membership on and refreshes the site stub.
  const ms = useMultisite()
  const onSite = ms ? await acceptSiteInviteAsync(ms.install, input.token, input.name, input.password, ctx.now(), ctx) : null
  if (ms && onSite) {
    // The site's own copy of the person (shown on its Users screen, needed to mint tokens) must now say active.
    refreshPerson(ms.install, ms.pool, onSite.id, ctx.now)
    return { user: onSite }
  }
  const user = await acceptInviteAsync(ctx, input.token, input.name, input.password)
  return { user: { id: user.id, name: user.name, email: user.email } }
})

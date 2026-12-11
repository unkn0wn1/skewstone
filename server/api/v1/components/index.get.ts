import { guiPrincipal, invoke } from '../../../services/agent/operations'
import { defineApi, requireActor } from '../../../utils/api'

// Every section type with the site's CSS and defaults for it. Editor and up (Spencer, 3 Dec 2026).
export default defineApi((event, ctx) => invoke(ctx, guiPrincipal(requireActor(event)), 'list_component_styles', {}))

import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { defineApi, requireActor } from '../../../../utils/api'

/** Builder bin list: same as list_pages deleted: true (no separate MCP list op). */
export default defineApi((event, ctx) => {
  const listed = invoke(ctx, guiPrincipal(requireActor(event)), 'list_pages', { deleted: true, pageSize: 100 }) as {
    items?: { id: string; title: string; path: string | null; deletedAt: string | null }[]
    pages?: { page_id: string; title: string; path: string | null; deleted_at?: string | null }[]
  }
  // GUI list_pages returns service shape { items }; MCP shape uses pages[].
  if (listed.items) return { items: listed.items }
  return {
    items: (listed.pages ?? []).map((p) => ({
      id: p.page_id,
      title: p.title,
      path: p.path,
      deletedAt: p.deleted_at ?? null,
    })),
  }
})

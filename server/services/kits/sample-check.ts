// Load the embeds a page points at, then run the shared sample-content check.
import { and, eq, inArray } from 'drizzle-orm'
import type { FieldIssue } from '../../../shared/issues'
import { embedIdsIn, sampleContentFindings, type SampleEmbed } from '../../../shared/kits/sample-content'
import type { PageDoc } from '../../../shared/page'
import { embeds } from '../../db/schema'
import type { ServiceCtx } from '../context'

export function sampleContentForPage(ctx: ServiceCtx, doc: PageDoc): FieldIssue[] {
  const ids = [...new Set(doc.blocks.flatMap((block) => embedIdsIn(block.props)))]
  const rows = ids.length
    ? ctx.db
        .select({ id: embeds.id, provider: embeds.provider, config: embeds.config })
        .from(embeds)
        .where(and(eq(embeds.siteId, ctx.siteId), inArray(embeds.id, ids)))
        .all()
    : []
  const byId = new Map<string, SampleEmbed>(rows.map((row) => [row.id, { provider: row.provider, config: row.config }]))
  return sampleContentFindings(doc, ctx.registry, byId)
}

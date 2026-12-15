// Text and link hits on each section's own props. A hit inside a column belongs to the child.
import { findLinks, pathString, searchText, type LinkHit } from './content'
import { sectionOwnProps } from '../blocks/columns'
import type { StoredBlock } from '../blocks/registry'
import { eachBlock } from '../blocks/walk'

export interface SectionTextHit {
  where: string
  blockId: string
  blockType: string
  parentId?: string
  column?: number
  snippet: string
}

export interface SectionLink {
  block: StoredBlock
  parentId?: string
  column?: number
  link: LinkHit
}

export function textHitsInBlocks(blocks: readonly StoredBlock[], query: string): SectionTextHit[] {
  const hits: SectionTextHit[] = []
  for (const visit of eachBlock(blocks)) {
    for (const hit of searchText(sectionOwnProps(visit.block), query)) {
      hits.push({
        where: `${visit.path}.props.${pathString(hit.path)}`,
        blockId: visit.block.id,
        blockType: visit.block.type,
        ...(visit.parentId !== undefined ? { parentId: visit.parentId, column: visit.column } : {}),
        snippet: hit.snippet,
      })
    }
  }
  return hits
}

export function linksInBlocks(blocks: readonly StoredBlock[]): SectionLink[] {
  const links: SectionLink[] = []
  for (const visit of eachBlock(blocks)) {
    for (const link of findLinks(sectionOwnProps(visit.block), 'block')) {
      links.push({
        block: visit.block,
        ...(visit.parentId !== undefined ? { parentId: visit.parentId, column: visit.column } : {}),
        link,
      })
    }
  }
  return links
}

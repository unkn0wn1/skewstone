// Migrated operations. The legacy table still lists every name. invoke() runs these first.
import { editSitePart } from './site-parts/edit_site_part'
import type { DefinedOperation } from './define'

export const definedOperations = [editSitePart]

const byName = new Map<string, DefinedOperation<unknown>>(definedOperations.map((op) => [op.name, op as DefinedOperation<unknown>]))

export function definedOperation(name: string): DefinedOperation<unknown> | undefined {
  return byName.get(name)
}

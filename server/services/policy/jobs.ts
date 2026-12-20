// Who may read a background job. A publisher follows a publish they started; admins and operators see any job.
import { can } from '../../../shared/roles'
import type { ActingAs } from '../context'

/** Admins and operators may read any job on the site. */
export function mayReadAnyJob(actor: ActingAs): boolean {
  return can(actor, 'settings.manage')
}

/**
 * Own jobs, a lead job that absorbed a job this person started, or any job for an admin or operator.
 * `mergedFromCreators` are the createdBy values of jobs merged into this one.
 */
export function mayReadJob(actor: ActingAs, createdBy: string | null, mergedFromCreators: readonly string[] = []): boolean {
  if (mayReadAnyJob(actor)) return true
  if (createdBy === actor.id) return true
  return mergedFromCreators.includes(actor.id)
}

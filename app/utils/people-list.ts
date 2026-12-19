/** Site count for the people list. Names stay on the person page. */
export function siteCountLabel(count: number): string {
  return count === 1 ? '1 site' : `${count} sites`
}

export function matchesPersonSearch(person: { name: string; email: string }, search: string): boolean {
  const needle = search.trim().toLowerCase()
  if (!needle) return true
  return person.name.toLowerCase().includes(needle) || person.email.toLowerCase().includes(needle)
}

/** Membership status for the Sites table. Role stays in the Role column. */
export function membershipStatusLabel(status: 'none' | 'invited' | 'active' | 'removed'): string {
  if (status === 'removed') return 'Disabled'
  if (status === 'invited') return 'Invited'
  if (status === 'active') return 'Active'
  return 'None'
}

/** Sites this person is not already on, so they can be added. */
export function spareSitesFor<T extends { id: string }>(
  memberships: { siteId: string; status: string }[],
  sites: T[],
): T[] {
  const taken = new Set(memberships.filter((row) => row.status !== 'none').map((row) => row.siteId))
  return sites.filter((site) => !taken.has(site.id))
}

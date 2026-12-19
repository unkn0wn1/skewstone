/** Site count for the people list. Names stay on the person page. */
export function siteCountLabel(count: number): string {
  return count === 1 ? '1 site' : `${count} sites`
}

export function matchesPersonSearch(person: { name: string; email: string }, search: string): boolean {
  const needle = search.trim().toLowerCase()
  if (!needle) return true
  return person.name.toLowerCase().includes(needle) || person.email.toLowerCase().includes(needle)
}

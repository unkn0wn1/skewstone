export type WorkspaceMode = 'publisher' | 'classic'

export const WORKSPACE_MODE_STORAGE_KEY = 'sb-workspace-mode'

export function readWorkspaceMode(): WorkspaceMode | null {
  if (typeof window === 'undefined') return null
  try {
    const value = window.localStorage.getItem(WORKSPACE_MODE_STORAGE_KEY)
    return value === 'publisher' || value === 'classic' ? value : null
  } catch {
    return null
  }
}

export function writeWorkspaceMode(mode: WorkspaceMode): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(WORKSPACE_MODE_STORAGE_KEY, mode)
  } catch {
    /* private browsing or storage disabled */
  }
}

export function resolveDefaultWorkspaceMode(opts: {
  saved: WorkspaceMode | null
  aiAvailable: boolean
  canReadPages: boolean
}): WorkspaceMode {
  if (!opts.canReadPages) return 'classic'
  if (opts.saved === 'publisher' || opts.saved === 'classic') return opts.saved
  return opts.aiAvailable ? 'publisher' : 'classic'
}

export function workspaceHomePath(mode: WorkspaceMode, siteSlug?: string | null): string {
  const leaf = mode === 'publisher' ? '/publisher' : '/pages'
  return siteSlug ? `/s/${siteSlug}${leaf}` : leaf
}

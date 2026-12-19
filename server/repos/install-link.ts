// Which install.db owns a site database. The map lives here so policy can read install.db without a service import.
import type Database from 'better-sqlite3'
import type { Db } from '../db/client'

const links = new WeakMap<object, Database.Database>()

export function linkInstallDb(db: Db, install: Database.Database): void {
  links.set(db, install)
}

export function maybeInstallDb(db: Db): Database.Database | null {
  return links.get(db) ?? null
}

export function installDb(db: Db): Database.Database {
  const install = links.get(db)
  if (!install) throw new Error('This site has no install database. Open it with openSiteWithInstall.')
  return install
}

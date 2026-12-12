import { findAdministrator } from '../../lib/accounts/status'
import { DEV_PROFILE } from '../../lib/agents'
import { boardPrincipal, isProfileAuthor } from '../../lib/board/connection'
import { ADMIN_FACTS_TTL_MS } from '../../lib/dev-agent/timing'
import { boardClient } from './board'
import { database } from './db'

// The administrator as Dev sees it: the web app's administrator account, and this deployment's
// Board principal, which their messages and Dev's own must carry.
export interface AdminFacts {
  readonly adminUserId: string | null
  readonly adminHandle: string | null
  readonly appPrincipal: string | null
}

export type ActiveAdmin = { [K in keyof AdminFacts]: string }

export function hasAdmin(facts: AdminFacts): facts is ActiveAdmin {
  return Boolean(facts.adminUserId && facts.adminHandle && facts.appPrincipal)
}

let cached: { at: number; facts: Promise<AdminFacts> } | null = null

async function load(): Promise<AdminFacts> {
  const [admin, app] = await Promise.all([
    database()
      .then((db) => (db ? findAdministrator(db) : null))
      .catch((error: unknown) => {
        console.error('[dev-agent] admin lookup failed:', error instanceof Error ? error.message : error)
        return null
      }),
    boardClient()
      .then((team) => (team ? boardPrincipal(team) : null))
      .catch((error: unknown) => {
        console.error('[dev-agent] board identity lookup failed:', error instanceof Error ? error.message : error)
        return null
      }),
  ])
  return { adminUserId: admin?.id ?? null, adminHandle: admin?.handle ?? null, appPrincipal: app }
}

export function freshAdminFacts(): Promise<AdminFacts> {
  const facts = load()
  cached = { at: Date.now(), facts }
  void facts.then((value) => {
    if (!hasAdmin(value) && cached?.facts === facts) cached = null
  })
  return facts
}

// Hooks and per-call approval may share a lookup. A dispatch rechecks live access.
export function adminFacts(): Promise<AdminFacts> {
  return cached && Date.now() - cached.at < ADMIN_FACTS_TTL_MS ? cached.facts : freshAdminFacts()
}

// A matching handle on another deployment or on a synced platform is a different author.
export function isAdminAuthor(author: { principal: string; profile: string | null }, facts: AdminFacts): boolean {
  return isProfileAuthor(author, facts.appPrincipal, facts.adminHandle)
}

export function isDevAuthor(author: { principal: string; profile: string | null }, facts: AdminFacts): boolean {
  return isProfileAuthor(author, facts.appPrincipal, DEV_PROFILE)
}

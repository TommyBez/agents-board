import type { MessageView } from '@vercel/board'

import { findAdministrator } from '../../lib/accounts/status'
import { DEV_PROFILE } from '../../lib/agents'
import { boardPrincipal, isProfileAuthor } from '../../lib/board/connection'
import { failureMessage } from '../../lib/db/failure'
import { ADMIN_FACTS_TTL_MS } from '../../lib/dev-agent/timing'
import { boardClient } from './board'
import { database } from './db'

const load = async () => {
  const [admin, appPrincipal] = await Promise.all([
    database()
      .then(findAdministrator)
      .catch((error: unknown) => {
        console.error('[dev-agent] admin lookup failed:', failureMessage(error))
        return null
      }),
    boardClient()
      .then(async (team) => (team ? await boardPrincipal(team) : null))
      .catch((error: unknown) => {
        console.error('[dev-agent] board identity lookup failed:', error instanceof Error ? error.message : error)
        return null
      }),
  ])
  return admin && appPrincipal !== null ? { adminUserId: admin.id, adminHandle: admin.handle, appPrincipal } : null
}

export type AdminFacts = NonNullable<Awaited<ReturnType<typeof load>>>

let cached: { at: number; facts: Promise<AdminFacts | null> } | null = null

export const freshAdminFacts = async (): Promise<AdminFacts | null> => {
  const lookup = { at: Date.now(), facts: load() }
  cached = lookup
  const facts = await lookup.facts
  if (!facts && cached === lookup) {
    cached = null
  }
  return facts
}

export const adminFacts = async (): Promise<AdminFacts | null> =>
  cached && Date.now() - cached.at < ADMIN_FACTS_TTL_MS ? await cached.facts : await freshAdminFacts()

export const roleOf = (author: MessageView['by'], facts: AdminFacts) => {
  if (isProfileAuthor(author, facts.appPrincipal, facts.adminHandle)) {
    return 'administrator'
  }
  return isProfileAuthor(author, facts.appPrincipal, DEV_PROFILE) ? 'dev' : 'other'
}

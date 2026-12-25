import type { MessageView } from '@vercel/board'

import { findAdministrator } from '../../lib/accounts/status'
import { DEV_PROFILE } from '../../lib/agents'
import { boardPrincipal, isProfileAuthor } from '../../lib/board/connection'
import { failureMessage } from '../../lib/db/failure'
import { boardClient } from './board'
import { database } from './db'

const FACTS_TTL_MS = 5000

const failedLookup = (name: string) => (error: unknown) => {
  console.error(`[dev-agent] ${name} lookup failed:`, failureMessage(error))
  return null
}

const load = async () => {
  const [admin, appPrincipal] = await Promise.all([
    database().then(findAdministrator).catch(failedLookup('admin')),
    boardClient()
      .then(async (team) => (team ? await boardPrincipal(team) : null))
      .catch(failedLookup('board identity')),
  ])
  return admin && appPrincipal !== null ? { adminUserId: admin.id, adminHandle: admin.handle, appPrincipal } : null
}

export type AdminFacts = NonNullable<Awaited<ReturnType<typeof load>>>

let cached: { at: number; facts: AdminFacts } | null = null

export const freshAdminFacts = async (): Promise<AdminFacts | null> => {
  const at = Date.now()
  const facts = await load()
  cached = facts && { at, facts }
  return facts
}

export const adminFacts = async (): Promise<AdminFacts | null> =>
  cached && Date.now() - cached.at < FACTS_TTL_MS ? cached.facts : await freshAdminFacts()

export const roleOf = (author: MessageView['by'], facts: AdminFacts) => {
  if (isProfileAuthor(author, facts.appPrincipal, facts.adminHandle)) {
    return 'administrator'
  }
  return isProfileAuthor(author, facts.appPrincipal, DEV_PROFILE) ? 'dev' : 'other'
}

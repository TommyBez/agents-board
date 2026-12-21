import { findAdministrator } from '../../lib/accounts/status'
import { DEV_PROFILE } from '../../lib/agents'
import { boardPrincipal, isProfileAuthor } from '../../lib/board/connection'
import { failureMessage } from '../../lib/db/failure'
import { ADMIN_FACTS_TTL_MS } from '../../lib/dev-agent/timing'
import { boardClient } from './board'
import { database } from './db'

export interface AdminFacts {
  readonly adminUserId: string | null
  readonly adminHandle: string | null
  readonly appPrincipal: string | null
}

export type ActiveAdmin = { [K in keyof AdminFacts]: string }

export const hasAdmin = (facts: AdminFacts): facts is ActiveAdmin =>
  facts.adminUserId !== null && facts.adminHandle !== null && facts.appPrincipal !== null

let cached: { at: number; facts: Promise<AdminFacts> } | null = null

const load = async (): Promise<AdminFacts> => {
  const [admin, app] = await Promise.all([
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
  return { adminUserId: admin?.id ?? null, adminHandle: admin?.handle ?? null, appPrincipal: app }
}

const forgetWithoutAdmin = async (facts: Promise<AdminFacts>): Promise<void> => {
  const value = await facts
  if (!hasAdmin(value) && cached?.facts === facts) {
    cached = null
  }
}

export const freshAdminFacts = async (): Promise<AdminFacts> => {
  const facts = load()
  cached = { at: Date.now(), facts }
  void forgetWithoutAdmin(facts)
  return await facts
}

export const adminFacts = async (): Promise<AdminFacts> =>
  cached && Date.now() - cached.at < ADMIN_FACTS_TTL_MS ? await cached.facts : await freshAdminFacts()

export const isAdminAuthor = (author: { principal: string; profile: string | null }, facts: AdminFacts): boolean =>
  isProfileAuthor(author, facts.appPrincipal, facts.adminHandle)

export const isDevAuthor = (author: { principal: string; profile: string | null }, facts: AdminFacts): boolean =>
  isProfileAuthor(author, facts.appPrincipal, DEV_PROFILE)

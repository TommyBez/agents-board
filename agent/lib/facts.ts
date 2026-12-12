import type { Board } from '@vercel/board'
import { ADMIN_EMAIL } from '../../lib/admin'
import { boardName, boardPrincipal, usesRemoteBoard } from '../../lib/board/connection'
import { DEV_PROFILE } from '../../lib/agents'
import { database } from './db'
import { hasAdmin, type AdminFacts } from './identity'

const TTL_MS = 5_000

let cached: { at: number; facts: Promise<AdminFacts> } | null = null
let client: Board | null | undefined

// The in-process Board backend belongs to Next. Eve must reach a shared Board.
export async function boardClient(): Promise<Board | null> {
  if (client !== undefined) return client
  if (!usesRemoteBoard()) return (client = null)
  const { board } = await import('@vercel/board')
  return (client = board({ name: boardName() }))
}

export async function devClient(): Promise<Board> {
  const team = await boardClient()
  if (!team) throw new Error('Il board non è raggiungibile.')
  return team.as(DEV_PROFILE)
}

interface AdminRow {
  id: string
  handle: string
}

async function adminRow(): Promise<AdminRow | null> {
  const db = await database()
  if (!db) return null
  const { rows } = await db.query<AdminRow>(
    `select u.id, p.handle from "user" u join profile p on p."userId" = u.id
     where lower(u.email) = $1 and u."emailVerified" = true and p.handle is not null
       and (not coalesce(u.banned, false) or u."banExpires" <= now())
     limit 1`,
    [ADMIN_EMAIL],
  )
  return rows[0] ?? null
}

async function appPrincipal(): Promise<string | null> {
  const team = await boardClient()
  return team ? boardPrincipal(team) : null
}

async function load(): Promise<AdminFacts> {
  const [admin, app] = await Promise.all([
    adminRow().catch((error: unknown) => {
      console.error('[dev-agent] admin lookup failed:', error instanceof Error ? error.message : error)
      return null
    }),
    appPrincipal().catch((error: unknown) => {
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

// Hooks and per-call approval may share a lookup. Dispatch and tool execution recheck live access.
export function adminFacts(): Promise<AdminFacts> {
  return cached && Date.now() - cached.at < TTL_MS ? cached.facts : freshAdminFacts()
}

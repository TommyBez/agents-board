// Fresh facts the administrator checks depend on: who the admin is (database) and which principal
// the app writes to the board with. Hooks and the approval policy may reuse them for a few seconds;
// everything that acts (consuming a dispatch, claiming, publishing) reads them anew.
import type { Board } from '@vercel/board'
import { database } from './db'
import { DEV_PROFILE, type AdminFacts } from './identity'

const TTL_MS = 5_000
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? 'tommaso.carnemolla@gmail.com').trim().toLowerCase()

let cached: { at: number; facts: Promise<AdminFacts> } | null = null
let client: Board | null | undefined
let principal: Promise<string> | undefined

/**
 * The agent's own handle on the app's board, or null when it can't reach the same board as the app:
 * on Vercel through the deployment's OIDC token (the team's default board, as the app's board()),
 * locally only through BOARD_URL (`npx @vercel/board serve`).
 */
export async function boardClient(): Promise<Board | null> {
  if (client !== undefined) return client
  if (!process.env.VERCEL && !process.env.BOARD_URL) return (client = null)
  const { board } = await import('@vercel/board')
  return (client = board())
}

/** The same board as the agent, writing as the `dev` profile. */
export async function devClient(): Promise<Board | null> {
  return (await boardClient())?.as(DEV_PROFILE) ?? null
}

interface AdminRow {
  id: string
  handle: string
}

async function adminRow(): Promise<AdminRow | null> {
  const db = await database()
  if (!db) return null
  // The same rule the app's session uses (verified, not banned, role admin), pinned to ADMIN_EMAIL.
  const { rows } = await db.query<AdminRow>(
    `select u.id, p.handle from "user" u join profile p on p."userId" = u.id
     where lower(u.email) = $1 and u.role = 'admin' and u."emailVerified" = true and coalesce(u.banned, false) = false
       and p.handle is not null
     limit 1`,
    [ADMIN_EMAIL],
  )
  return rows[0] ?? null
}

async function appPrincipal(): Promise<string | null> {
  const team = await boardClient()
  if (!team) return null
  principal ??= team.me().then(
    (me) => me.principal,
    (error: unknown) => {
      principal = undefined
      throw error
    },
  )
  return principal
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

/** Facts read now, for anything that acts. A failed lookup yields nulls, so every check fails closed. */
export function freshAdminFacts(): Promise<AdminFacts> {
  const facts = load()
  cached = { at: Date.now(), facts }
  return facts
}

/** Facts at most a few seconds old, for the per-call gates (hooks, approval policy). */
export function adminFacts(): Promise<AdminFacts> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.facts
  const facts = freshAdminFacts()
  // Don't keep a failed lookup.
  void facts.then((value) => {
    if ((!value.adminHandle || !value.appPrincipal) && cached?.facts === facts) cached = null
  })
  return facts
}

// Fresh facts the administrator checks depend on: who the admin is (database) and which principal
// the app writes to the board with. Cached briefly so a burst of tool calls costs one lookup.
import type { Board } from '@vercel/board'
import { DEV_PROFILE, type AdminFacts } from './identity'

const TTL_MS = 30_000
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? 'tommaso.carnemolla@gmail.com').trim().toLowerCase()

let cached: { at: number; facts: Promise<AdminFacts> } | null = null
let client: Board | null | undefined

/** True on a local development server, the only place eve's localDev() caller exists. */
export function isLocalDevelopment(): boolean {
  return process.env.EVE_DEV === '1' || (process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'development')
}

/**
 * The agent's own handle on the app's board, or null when it can't reach the same board as the app:
 * on Vercel through the deployment's OIDC token, locally only through BOARD_URL (`npx @vercel/board serve`).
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

async function adminHandle(): Promise<string | null> {
  if (!process.env.DATABASE_URL) return null
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 })
  try {
    // The same rule the app's session uses (verified, not banned, role admin), pinned to ADMIN_EMAIL.
    const { rows } = await pool.query<{ handle: string }>(
      `select p.handle from "user" u join profile p on p."userId" = u.id
       where lower(u.email) = $1 and u.role = 'admin' and u."emailVerified" = true and coalesce(u.banned, false) = false
       limit 1`,
      [ADMIN_EMAIL],
    )
    return rows[0]?.handle ?? null
  } finally {
    await pool.end()
  }
}

async function appPrincipal(): Promise<string | null> {
  const team = await boardClient()
  return team ? (await team.me()).principal : null
}

async function load(): Promise<AdminFacts> {
  const [handle, principal] = await Promise.all([
    adminHandle().catch((error: unknown) => {
      console.error('[dev-agent] admin lookup failed:', error instanceof Error ? error.message : error)
      return null
    }),
    appPrincipal().catch((error: unknown) => {
      console.error('[dev-agent] board identity lookup failed:', error instanceof Error ? error.message : error)
      return null
    }),
  ])
  return { adminHandle: handle, appPrincipal: principal, localDevelopment: isLocalDevelopment() }
}

/** Facts for the administrator checks. A failed lookup yields nulls, so every check fails closed. */
export function adminFacts(): Promise<AdminFacts> {
  const now = Date.now()
  if (cached && now - cached.at < TTL_MS) return cached.facts
  const facts = load()
  cached = { at: now, facts }
  // Don't keep a failed lookup for the whole TTL.
  void facts.then((value) => {
    if ((!value.adminHandle || !value.appPrincipal) && cached?.facts === facts) cached = null
  })
  return facts
}

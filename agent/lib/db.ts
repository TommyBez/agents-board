import type { Pool } from 'pg'

let pool: Promise<Pool | null> | undefined

export function database(): Promise<Pool | null> {
  pool ??= (async () => {
    if (!process.env.DATABASE_URL) return null
    const { default: pg } = await import('pg')
    return new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 })
  })()
  return pool
}

export async function requireDatabase(): Promise<Pool> {
  const db = await database()
  if (!db) throw new Error('DATABASE_URL is not set')
  return db
}

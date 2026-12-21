import type { Pool } from 'pg'

let pool: Promise<Pool> | undefined

export const database = async (): Promise<Pool> => {
  pool ??= import('pg').then(({ default: pg }) => new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 }))
  return await pool
}

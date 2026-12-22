import 'server-only'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

import { verifiedTls } from './connection'

export const pool = new Pool({ connectionString: verifiedTls(process.env.DATABASE_URL) })
export const db = drizzle(pool)
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

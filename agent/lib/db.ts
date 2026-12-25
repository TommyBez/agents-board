import { verifiedTls } from '../../lib/db/connection'
import type { Database } from '../../lib/db/database'

let connection: Promise<Database> | undefined

const connect = async (): Promise<Database> => {
  const { drizzle } = await import('drizzle-orm/node-postgres')
  return drizzle({ connection: { connectionString: verifiedTls(process.env.DATABASE_URL), max: 3 } })
}

export const database = async (): Promise<Database> => {
  connection ??= connect()
  return await connection
}

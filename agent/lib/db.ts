import { verifiedTls } from '../../lib/db/connection'
import type { Database } from '../../lib/db/database'

let client: Database | undefined

export const database = async (): Promise<Database> => {
  const { drizzle } = await import('drizzle-orm/node-postgres')
  return (client ??= drizzle({ connection: { connectionString: verifiedTls(process.env.DATABASE_URL), max: 3 } }))
}

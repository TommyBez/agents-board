import { randomUUID } from 'node:crypto'
import { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import pg from 'pg'

export async function testDatabase({ beforeSpaces, onClose = after } = {}) {
  const server = process.env.TEST_DATABASE_URL
  if (!server) throw new Error('No test database: run the tests with pnpm test or pnpm test:file, which start one when TEST_DATABASE_URL is not set.')

  const schema = `t_board_test_${randomUUID().replaceAll('-', '')}`
  const connection = new URL(server)
  connection.searchParams.set('options', `-c search_path=${schema}`)
  const url = connection.href
  process.env.DATABASE_URL = url
  const db = new pg.Pool({ connectionString: url, max: 4 })
  let created = false

  async function close() {
    try {
      if (created) await db.query(`DROP SCHEMA "${schema}" CASCADE`)
    } finally {
      await db.end()
    }
  }

  try {
    await db.query(`CREATE SCHEMA "${schema}"`)
    created = true
    const { rows } = await db.query('SELECT current_schema() AS name')
    if (rows[0].name !== schema) throw new Error('Test schema was not selected')
    const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url))
    for (const [index, migration] of readMigrationFiles({ migrationsFolder }).entries()) {
      if (index === 1 && beforeSpaces) await beforeSpaces(db)
      for (const statement of migration.sql) {
        if (statement.trim()) await db.query(statement.replace(/"public"\.|\bpublic\./g, `"${schema}".`))
      }
    }
  } catch (error) {
    await close()
    throw error
  }
  onClose(close)
  return { db, url }
}

import { randomUUID } from 'node:crypto'
import { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import pg from 'pg'

export async function testDatabase({ beforeSpaces, onClose = after } = {}) {
  const url = process.env.TEST_DATABASE_URL
  if (!url) return { db: null, skip: 'Set TEST_DATABASE_URL to run PostgreSQL tests' }

  const schema = `t_board_test_${randomUUID().replaceAll('-', '')}`
  const connection = new URL(url)
  connection.searchParams.set('options', `-c search_path=${schema}`)
  process.env.DATABASE_URL = connection.href
  const db = new pg.Pool({ connectionString: connection.href, max: 4 })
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
  return { db, skip: false }
}

import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after } from 'node:test'
import { fileURLToPath } from 'node:url'

import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

export const testDatabase = async ({ onClose = after } = {}) => {
  const server = process.env.TEST_DATABASE_URL
  if (!server) {
    throw new Error('No test database: run the tests with pnpm test or pnpm test:file, which start one when TEST_DATABASE_URL is not set.')
  }

  const schema = `t_board_test_${randomUUID().replaceAll('-', '')}`
  const connection = new URL(server)
  connection.searchParams.set('options', `-c search_path=${schema}`)
  const url = connection.href
  process.env.DATABASE_URL = url
  const pool = new Pool({ connectionString: url, max: 4 })
  let created = false

  const close = async () => {
    try {
      if (created) {
        await pool.query(`DROP SCHEMA "${schema}" CASCADE`)
      }
    } finally {
      await pool.end()
    }
  }

  try {
    await pool.query(`CREATE SCHEMA "${schema}"`)
    created = true
    const { rows } = await pool.query('SELECT current_schema() AS name')
    if (rows[0].name !== schema) {
      throw new Error('Test schema was not selected')
    }
    const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url))
    const statements = readMigrationFiles({ migrationsFolder }).flatMap(({ sql }) => sql.filter((statement) => statement.trim()))
    await Array.fromAsync(statements, (statement) => pool.query(statement.replaceAll(/"public"\.|\bpublic\./gu, `"${schema}".`)))
  } catch (error) {
    await close()
    throw error
  }
  onClose(close)
  return { db: drizzle(pool), url }
}

export const applyMigration = async (db, tag) => {
  const migration = await readFile(new URL(`../../drizzle/${tag}.sql`, import.meta.url), 'utf-8')
  await Array.fromAsync(migration.split('--> statement-breakpoint'), async (statement) => await db.$client.query(statement))
}

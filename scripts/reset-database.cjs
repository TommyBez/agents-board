const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { Client } = require('pg')

// Deletes everything in the database's public schema (every table, row, index, function and trigger),
// recreates the schema empty, then runs `pnpm db:setup` on it. Refuses to run without an explicit
// confirmation: `pnpm db:reset -- --yes`, or DB_RESET_CONFIRM=yes in the environment.

const confirmed = process.argv.slice(2).includes('--yes') || process.env.DB_RESET_CONFIRM === 'yes'

function target(connectionString) {
  try {
    const url = new URL(connectionString)
    return `${url.hostname}${url.port ? `:${url.port}` : ''}${url.pathname}`
  } catch {
    return 'the database in DATABASE_URL'
  }
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.')
  const where = target(process.env.DATABASE_URL)
  if (!confirmed) {
    console.error(`db:reset deletes every table and row of ${where}, then creates the schema again.`)
    console.error('Run it again with --yes (pnpm db:reset -- --yes) or DB_RESET_CONFIRM=yes to go ahead.')
    process.exit(1)
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    await client.query('BEGIN')
    await client.query('DROP SCHEMA IF EXISTS public CASCADE')
    // As a new database has it: owned by the database owner, usable by everyone.
    await client.query('CREATE SCHEMA public')
    await client.query(`COMMENT ON SCHEMA public IS 'standard public schema'`)
    await client.query('GRANT USAGE ON SCHEMA public TO PUBLIC')
    await client.query(`DO $$ BEGIN ALTER SCHEMA public OWNER TO pg_database_owner; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$`)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    await client.end()
  }
  console.log(`emptied the public schema of ${where}`)

  // The same steps as `pnpm db:setup`, read from package.json so there is one list.
  const root = path.join(__dirname, '..')
  const setup = require(path.join(root, 'package.json')).scripts['db:setup']
  const result = spawnSync(setup, { cwd: root, shell: true, stdio: 'inherit', env: process.env })
  if (result.status !== 0) throw new Error(`db:setup failed (exit ${result.status ?? result.signal})`)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})

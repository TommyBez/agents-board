const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { Client } = require('pg')

const EMPTY_DATABASE = `
  DROP SCHEMA IF EXISTS public CASCADE;
  DROP SCHEMA IF EXISTS drizzle CASCADE;
  CREATE SCHEMA public;
  COMMENT ON SCHEMA public IS 'standard public schema';
  GRANT USAGE ON SCHEMA public TO PUBLIC;
  DO $$ BEGIN ALTER SCHEMA public OWNER TO pg_database_owner; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
`

const reset = async () => {
  const { DATABASE_URL } = process.env
  if (!DATABASE_URL) {
    throw new Error('DATABASE_URL is not set.')
  }
  const url = URL.parse(DATABASE_URL)
  const target = url ? `${url.host}${url.pathname}` : 'the database in DATABASE_URL'
  if (!process.argv.includes('--yes')) {
    throw new Error(
      `db:reset deletes every table and row of ${target}, then creates the schema again.\nRun it again with --yes (pnpm db:reset -- --yes) to go ahead.`
    )
  }

  const client = new Client({ connectionString: DATABASE_URL })
  await client.connect()
  try {
    await client.query(EMPTY_DATABASE)
  } finally {
    await client.end()
  }
  console.log(`emptied the public schema of ${target}`)

  const { status, signal } = spawnSync('pnpm', ['db:migrate'], { cwd: path.join(__dirname, '..'), stdio: 'inherit' })
  if (status !== 0) {
    throw new Error(`migrate failed (exit ${status ?? signal})`)
  }
}

const run = async () => {
  try {
    await reset()
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}

void run()

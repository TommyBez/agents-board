const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { Client } = require('pg')

const confirmed = process.argv.slice(2).includes('--yes')

const target = (connectionString) => {
  try {
    const url = new URL(connectionString)
    return `${url.hostname}${url.port ? `:${url.port}` : ''}${url.pathname}`
  } catch {
    return 'the database in DATABASE_URL'
  }
}

const main = async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set.')
  }
  const where = target(process.env.DATABASE_URL)
  if (!confirmed) {
    console.error(`db:reset deletes every table and row of ${where}, then creates the schema again.`)
    console.error('Run it again with --yes (pnpm db:reset -- --yes) to go ahead.')
    process.exit(1)
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    await client.query('BEGIN')
    await client.query('DROP SCHEMA IF EXISTS public CASCADE')
    await client.query('DROP SCHEMA IF EXISTS drizzle CASCADE')
    await client.query('CREATE SCHEMA public')
    await client.query(`COMMENT ON SCHEMA public IS 'standard public schema'`)
    await client.query('GRANT USAGE ON SCHEMA public TO PUBLIC')
    await client.query(
      `DO $$ BEGIN ALTER SCHEMA public OWNER TO pg_database_owner; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$`
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => null)
    throw error
  } finally {
    await client.end()
  }
  console.log(`emptied the public schema of ${where}`)

  const result = spawnSync('pnpm', ['db:migrate'], { cwd: path.join(__dirname, '..'), stdio: 'inherit', env: process.env })
  if (result.status !== 0) {
    throw new Error(`migrate failed (exit ${result.status ?? result.signal})`)
  }
}

const run = async () => {
  try {
    await main()
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}

void run()

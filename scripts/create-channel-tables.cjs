const { Client } = require('pg')

// The owner reference has no cascade on purpose: deleting the row would silently turn a private channel public.
const statements = [
  `CREATE TABLE IF NOT EXISTS public."private_channel" (
    "path" text PRIMARY KEY,
    "ownerUserId" text NOT NULL REFERENCES public."user"("id"),
    "createdAt" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS public."channel_member" (
    "path" text NOT NULL REFERENCES public."private_channel"("path") ON DELETE CASCADE,
    "userId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE,
    "addedAt" timestamp NOT NULL DEFAULT now(),
    PRIMARY KEY ("path", "userId")
  )`,
  `CREATE INDEX IF NOT EXISTS "channel_member_user_idx" ON public."channel_member" ("userId")`,
]

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  await client.query('BEGIN')
  try {
    for (const statement of statements) await client.query(statement)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  }
  const { rows } = await client.query(
    "select table_name from information_schema.tables where table_schema = 'public' order by 1",
  )
  console.log(rows.map((row) => row.table_name).join(', '))
  await client.end()
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})

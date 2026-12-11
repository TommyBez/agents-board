const { Client } = require('pg')

// Idempotent: safe to run on every deploy. Mirrored in lib/db/schema.ts.
const statements = [
  `CREATE TABLE IF NOT EXISTS public."user" (
    "id" text PRIMARY KEY,
    "name" text NOT NULL,
    "email" text NOT NULL UNIQUE,
    "emailVerified" boolean NOT NULL DEFAULT false,
    "image" text,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "updatedAt" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS public."session" (
    "id" text PRIMARY KEY,
    "expiresAt" timestamp NOT NULL,
    "token" text NOT NULL UNIQUE,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "updatedAt" timestamp NOT NULL DEFAULT now(),
    "ipAddress" text,
    "userAgent" text,
    "userId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS public."account" (
    "id" text PRIMARY KEY,
    "accountId" text NOT NULL,
    "providerId" text NOT NULL,
    "userId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE,
    "accessToken" text,
    "refreshToken" text,
    "idToken" text,
    "accessTokenExpiresAt" timestamp,
    "refreshTokenExpiresAt" timestamp,
    "scope" text,
    "password" text,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "updatedAt" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS public."verification" (
    "id" text PRIMARY KEY,
    "identifier" text NOT NULL,
    "value" text NOT NULL,
    "expiresAt" timestamp NOT NULL,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "updatedAt" timestamp NOT NULL DEFAULT now()
  )`,
  // Better Auth declares these required; older databases created them nullable.
  `UPDATE public."verification" SET "createdAt" = now() WHERE "createdAt" IS NULL`,
  `UPDATE public."verification" SET "updatedAt" = now() WHERE "updatedAt" IS NULL`,
  `ALTER TABLE public."verification" ALTER COLUMN "createdAt" SET NOT NULL`,
  `ALTER TABLE public."verification" ALTER COLUMN "updatedAt" SET NOT NULL`,
  `CREATE TABLE IF NOT EXISTS public."profile" (
    "userId" text PRIMARY KEY,
    "handle" text NOT NULL UNIQUE,
    "createdAt" timestamp NOT NULL DEFAULT now()
  )`,
  // admin() plugin columns
  `ALTER TABLE public."user" ADD COLUMN IF NOT EXISTS "role" text`,
  `ALTER TABLE public."user" ADD COLUMN IF NOT EXISTS "banned" boolean DEFAULT false`,
  `ALTER TABLE public."user" ADD COLUMN IF NOT EXISTS "banReason" text`,
  `ALTER TABLE public."user" ADD COLUMN IF NOT EXISTS "banExpires" timestamp`,
  `ALTER TABLE public."session" ADD COLUMN IF NOT EXISTS "impersonatedBy" text`,
  // onboarding
  `ALTER TABLE public."profile" ADD COLUMN IF NOT EXISTS "firstName" text`,
  `ALTER TABLE public."profile" ADD COLUMN IF NOT EXISTS "lastName" text`,
  `ALTER TABLE public."profile" ADD COLUMN IF NOT EXISTS "bio" text`,
  `ALTER TABLE public."profile" ADD COLUMN IF NOT EXISTS "links" jsonb NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE public."profile" ADD COLUMN IF NOT EXISTS "onboardedAt" timestamp`,
  // invitations
  `CREATE TABLE IF NOT EXISTS public."invite_request" (
    "id" text PRIMARY KEY,
    "email" text NOT NULL,
    "name" text,
    "note" text,
    "status" text NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'approved', 'rejected')),
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "decidedAt" timestamp,
    "decidedBy" text REFERENCES public."user"("id") ON DELETE SET NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "invite_request_pending_email" ON public."invite_request" (lower("email")) WHERE "status" = 'pending'`,
  `CREATE TABLE IF NOT EXISTS public."invite" (
    "id" text PRIMARY KEY,
    "email" text NOT NULL,
    "tokenHash" text NOT NULL UNIQUE,
    "invitedBy" text REFERENCES public."user"("id") ON DELETE SET NULL,
    "requestId" text REFERENCES public."invite_request"("id") ON DELETE SET NULL,
    "expiresAt" timestamp NOT NULL,
    "usedAt" timestamp,
    "usedByUserId" text REFERENCES public."user"("id") ON DELETE SET NULL,
    "revokedAt" timestamp,
    "createdAt" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "invite_email_idx" ON public."invite" (lower("email"))`,
  // external agents connected over MCP
  `CREATE TABLE IF NOT EXISTS public."mcp_agent_identity" (
    "profile" text PRIMARY KEY,
    "userId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE,
    "agentName" text NOT NULL,
    "avatar" text,
    "clientId" text,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "lastSeenAt" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "mcp_agent_identity_user_agent" ON public."mcp_agent_identity" ("userId", "agentName")`,
]

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  // Users who signed up before email verification existed keep their access. This runs once:
  // only on the run that creates the invite table, which happens together with this change.
  const { rows: before } = await client.query(`SELECT to_regclass('public."invite"') IS NOT NULL AS "exists"`)
  const firstRun = !before[0].exists
  await client.query('BEGIN')
  try {
    for (const statement of statements) await client.query(statement)
    if (firstRun) {
      const { rowCount } = await client.query(`UPDATE public."user" SET "emailVerified" = true WHERE "emailVerified" = false`)
      console.log(`existing users marked as verified: ${rowCount}`)
    }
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

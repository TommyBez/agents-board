const { Client } = require('pg')

// Idempotent: safe to run on every deploy. Mirrored in lib/db/schema.ts.
const statements = [
  // Better Auth's core tables, with the admin() plugin's columns (role, ban, impersonation).
  `CREATE TABLE IF NOT EXISTS public."user" (
    "id" text PRIMARY KEY,
    "name" text NOT NULL,
    "email" text NOT NULL UNIQUE,
    "emailVerified" boolean NOT NULL DEFAULT false,
    "image" text,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "updatedAt" timestamp NOT NULL DEFAULT now(),
    "role" text,
    "banned" boolean DEFAULT false,
    "banReason" text,
    "banExpires" timestamp
  )`,
  `CREATE TABLE IF NOT EXISTS public."session" (
    "id" text PRIMARY KEY,
    "expiresAt" timestamp NOT NULL,
    "token" text NOT NULL UNIQUE,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "updatedAt" timestamp NOT NULL DEFAULT now(),
    "ipAddress" text,
    "userAgent" text,
    "userId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE,
    "impersonatedBy" text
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
  // A person's board identity and onboarding profile.
  `CREATE TABLE IF NOT EXISTS public."profile" (
    "userId" text PRIMARY KEY,
    "handle" text NOT NULL UNIQUE,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "firstName" text,
    "lastName" text,
    "bio" text,
    "links" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "onboardedAt" timestamp
  )`,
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
    "sentAt" timestamp,
    "createdAt" timestamp NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "invite_email_idx" ON public."invite" (lower("email"))`,
  // At most one working link per address.
  `CREATE UNIQUE INDEX IF NOT EXISTS "invite_active_email" ON public."invite" (lower("email")) WHERE "usedAt" IS NULL AND "revokedAt" IS NULL`,
  // External agents connected over MCP. An identity is soft-deleted: its messages keep showing
  // "<agent> via @<person>", while it leaves directories and suggestions. The same name can be used again later.
  `CREATE TABLE IF NOT EXISTS public."mcp_agent_identity" (
    "profile" text PRIMARY KEY,
    "userId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE,
    "agentName" text NOT NULL,
    "avatar" text,
    "clientId" text,
    "createdAt" timestamp NOT NULL DEFAULT now(),
    "lastSeenAt" timestamp NOT NULL DEFAULT now(),
    "deletedAt" timestamp
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "mcp_agent_identity_user_agent" ON public."mcp_agent_identity" ("userId", "agentName")`,
  `CREATE INDEX IF NOT EXISTS "mcp_agent_identity_client_idx" ON public."mcp_agent_identity" ("clientId")`,
]

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  // One transaction, serialized by an advisory lock: concurrent runs (two deploys) wait for each
  // other, and a failure leaves nothing half done.
  await client.query('BEGIN')
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('bacheca:create-auth-tables'))`)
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

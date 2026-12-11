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
  // Before the index below: of several working links for one address only the newest stays.
  `UPDATE public."invite" AS i SET "revokedAt" = now()
    WHERE i."usedAt" IS NULL AND i."revokedAt" IS NULL AND EXISTS (
      SELECT 1 FROM public."invite" AS j
      WHERE lower(j."email") = lower(i."email") AND j."usedAt" IS NULL AND j."revokedAt" IS NULL
        AND (j."createdAt", j."id") > (i."createdAt", i."id")
    )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "invite_active_email" ON public."invite" (lower("email")) WHERE "usedAt" IS NULL AND "revokedAt" IS NULL`,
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

// The administrator account is the one with this email (lib/admin.ts reads the same variable).
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'tommaso.carnemolla@gmail.com').trim().toLowerCase()

// Person handles under the current rules (lib/board-actors.ts isValidPersonHandle), for the report only.
const RESERVED_HANDLES = new Set(['dev', 'scout', 'critic', 'scriba', 'bacheca', 'admin', 'client', 'me'])
const isValidPersonHandle = (handle) =>
  /^[a-z][a-z0-9-]{1,23}$/.test(handle) && !handle.includes('--') && /[a-z0-9]$/.test(handle) && !RESERVED_HANDLES.has(handle)

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  // One transaction, serialized by an advisory lock: concurrent runs (two deploys) wait for each
  // other, and a failure leaves nothing half done. Every step can run again.
  await client.query('BEGIN')
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('bacheca:create-auth-tables'))`)
    const { rows: columns } = await client.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'invite' AND column_name = 'sentAt'`,
    )
    for (const statement of statements) await client.query(statement)
    if (columns.length === 0) {
      // Invites from before delivery was tracked: assume their email went out.
      await client.query(`ALTER TABLE public."invite" ADD COLUMN IF NOT EXISTS "sentAt" timestamp`)
      await client.query(`UPDATE public."invite" SET "sentAt" = "createdAt" WHERE "sentAt" IS NULL`)
    }
    // An unverified account holds no role and no session. Its address was never proven, so it may be a
    // squatter (main had no verification), and Better Auth's own endpoints (admin plugin, OAuth) trust
    // any live session whatever emailVerified says. Its owner signs in again after verifying; the
    // administrator's account gets the role back through its access link (/sign-up/admin).
    const demoted = await client.query(
      `UPDATE public."user" SET "role" = 'user', "updatedAt" = now() WHERE NOT "emailVerified" AND "role" = 'admin'`,
    )
    if (demoted.rowCount) console.log(`unverified accounts that lost the admin role: ${demoted.rowCount}`)
    const signedOut = await client.query(
      `DELETE FROM public."session" WHERE "userId" IN (SELECT "id" FROM public."user" WHERE NOT "emailVerified")`,
    )
    if (signedOut.rowCount) console.log(`sessions of unverified accounts removed: ${signedOut.rowCount}`)
    // A verified account with the administrator's email gets the role.
    const promoted = await client.query(
      `UPDATE public."user" SET "role" = 'admin', "updatedAt" = now()
       WHERE lower("email") = $1 AND "emailVerified" AND "role" IS DISTINCT FROM 'admin'`,
      [ADMIN_EMAIL],
    )
    if (promoted.rowCount) console.log(`administrator account promoted: ${ADMIN_EMAIL}`)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  }
  // Accounts from before email verification are not verified: they get a link at their next sign-in.
  const { rows: unverified } = await client.query(`SELECT count(*)::int AS n FROM public."user" WHERE NOT "emailVerified"`)
  if (unverified[0].n) console.log(`accounts still to verify their email: ${unverified[0].n}`)
  const { rows: handles } = await client.query(`SELECT "handle" FROM public."profile"`)
  const legacy = handles.filter((row) => !isValidPersonHandle(row.handle)).length
  if (legacy) console.log(`profiles whose handle must be chosen again at onboarding: ${legacy}`)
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

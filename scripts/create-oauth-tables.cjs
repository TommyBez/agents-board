const { Client } = require('pg')

// Tables for the OAuth 2.1 authorization server used by MCP clients: jwt() (jwks) and
// @better-auth/mcp + @better-auth/cimd (oauth*). Generated with Better Auth's getMigrations()
// for better-auth 1.7.30 and made idempotent; regenerate rather than edit by hand when upgrading.
const statements = [
  `CREATE TABLE IF NOT EXISTS public."jwks" (
    "id" text not null primary key,
    "publicKey" text not null,
    "privateKey" text not null,
    "createdAt" timestamptz not null,
    "expiresAt" timestamptz,
    "alg" text,
    "crv" text
  )`,
  `CREATE TABLE IF NOT EXISTS public."oauthClient" (
    "id" text not null primary key,
    "clientId" text not null unique,
    "clientSecret" text,
    "clientDiscoveryId" text,
    "disabled" boolean,
    "skipConsent" boolean,
    "enableEndSession" boolean,
    "subjectType" text,
    "scopes" jsonb,
    "clientCredentialsScopes" jsonb,
    "userId" text references public."user" ("id") on delete cascade,
    "createdAt" timestamptz,
    "updatedAt" timestamptz,
    "name" text,
    "uri" text,
    "icon" text,
    "contacts" jsonb,
    "tos" text,
    "policy" text,
    "softwareId" text,
    "softwareVersion" text,
    "softwareStatement" text,
    "redirectUris" jsonb not null,
    "postLogoutRedirectUris" jsonb,
    "backchannelLogoutUri" text,
    "backchannelLogoutSessionRequired" boolean,
    "tokenEndpointAuthMethod" text,
    "applicationType" text,
    "jwks" text,
    "jwksUri" text,
    "grantTypes" jsonb,
    "responseTypes" jsonb,
    "requirePKCE" boolean,
    "dpopBoundAccessTokens" boolean,
    "referenceId" text,
    "metadata" jsonb
  )`,
  `CREATE TABLE IF NOT EXISTS public."oauthResource" (
    "id" text not null primary key,
    "identifier" text not null unique,
    "name" text not null,
    "accessTokenTtl" integer,
    "refreshTokenTtl" integer,
    "signingAlgorithm" text,
    "signingKeyId" text,
    "allowedScopes" jsonb,
    "customClaims" jsonb,
    "dpopBoundAccessTokensRequired" boolean,
    "disabled" boolean,
    "createdAt" timestamptz,
    "updatedAt" timestamptz,
    "policyVersion" integer,
    "metadata" jsonb
  )`,
  `CREATE TABLE IF NOT EXISTS public."oauthClientResource" (
    "id" text not null primary key,
    "clientId" text not null references public."oauthClient" ("clientId") on delete cascade,
    "resourceId" text not null references public."oauthResource" ("identifier") on delete cascade,
    "metadata" jsonb,
    "createdAt" timestamptz
  )`,
  `CREATE TABLE IF NOT EXISTS public."oauthRefreshToken" (
    "id" text not null primary key,
    "token" text not null unique,
    "clientId" text not null references public."oauthClient" ("clientId") on delete cascade,
    "sessionId" text references public."session" ("id") on delete set null,
    "userId" text not null references public."user" ("id") on delete cascade,
    "referenceId" text,
    "authorizationCodeId" text,
    "resources" jsonb,
    "requestedUserInfoClaims" jsonb,
    "expiresAt" timestamptz not null,
    "createdAt" timestamptz not null,
    "revoked" timestamptz,
    "rotatedAt" timestamptz,
    "rotationReplayResponse" text,
    "rotationReplayExpiresAt" timestamptz,
    "authTime" timestamptz,
    "confirmation" jsonb,
    "scopes" jsonb not null
  )`,
  `CREATE TABLE IF NOT EXISTS public."oauthAccessToken" (
    "id" text not null primary key,
    "token" text not null unique,
    "clientId" text not null references public."oauthClient" ("clientId") on delete cascade,
    "sessionId" text references public."session" ("id") on delete set null,
    "userId" text references public."user" ("id") on delete cascade,
    "referenceId" text,
    "authorizationCodeId" text,
    "resources" jsonb,
    "requestedUserInfoClaims" jsonb,
    "refreshId" text references public."oauthRefreshToken" ("id") on delete cascade,
    "expiresAt" timestamptz not null,
    "createdAt" timestamptz not null,
    "revoked" timestamptz,
    "confirmation" jsonb,
    "scopes" jsonb not null
  )`,
  `CREATE TABLE IF NOT EXISTS public."oauthConsent" (
    "id" text not null primary key,
    "clientId" text not null references public."oauthClient" ("clientId") on delete cascade,
    "userId" text references public."user" ("id") on delete cascade,
    "referenceId" text,
    "resources" jsonb,
    "requestedUserInfoClaims" jsonb,
    "scopes" jsonb not null,
    "createdAt" timestamptz not null,
    "updatedAt" timestamptz not null
  )`,
  `CREATE TABLE IF NOT EXISTS public."oauthClientAssertion" (
    "id" text not null primary key,
    "expiresAt" timestamptz not null
  )`,
  `CREATE INDEX IF NOT EXISTS "oauthClient_userId_idx" ON public."oauthClient" ("userId")`,
  `CREATE INDEX IF NOT EXISTS "oauthClientResource_clientId_idx" ON public."oauthClientResource" ("clientId")`,
  `CREATE INDEX IF NOT EXISTS "oauthClientResource_resourceId_idx" ON public."oauthClientResource" ("resourceId")`,
  `CREATE INDEX IF NOT EXISTS "oauthRefreshToken_clientId_idx" ON public."oauthRefreshToken" ("clientId")`,
  `CREATE INDEX IF NOT EXISTS "oauthRefreshToken_sessionId_idx" ON public."oauthRefreshToken" ("sessionId")`,
  `CREATE INDEX IF NOT EXISTS "oauthRefreshToken_userId_idx" ON public."oauthRefreshToken" ("userId")`,
  `CREATE INDEX IF NOT EXISTS "oauthRefreshToken_authorizationCodeId_idx" ON public."oauthRefreshToken" ("authorizationCodeId")`,
  `CREATE INDEX IF NOT EXISTS "oauthAccessToken_clientId_idx" ON public."oauthAccessToken" ("clientId")`,
  `CREATE INDEX IF NOT EXISTS "oauthAccessToken_sessionId_idx" ON public."oauthAccessToken" ("sessionId")`,
  `CREATE INDEX IF NOT EXISTS "oauthAccessToken_userId_idx" ON public."oauthAccessToken" ("userId")`,
  `CREATE INDEX IF NOT EXISTS "oauthAccessToken_authorizationCodeId_idx" ON public."oauthAccessToken" ("authorizationCodeId")`,
  `CREATE INDEX IF NOT EXISTS "oauthAccessToken_refreshId_idx" ON public."oauthAccessToken" ("refreshId")`,
  `CREATE INDEX IF NOT EXISTS "oauthConsent_clientId_idx" ON public."oauthConsent" ("clientId")`,
  // One consent per person and client: Better Auth looks it up, then inserts, so two concurrent approvals could otherwise make two.
  `CREATE UNIQUE INDEX IF NOT EXISTS "oauthConsent_userId_clientId_uidx" ON public."oauthConsent" ("userId", "clientId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "oauthClientResource_clientId_resourceId_uidx" ON public."oauthClientResource" ("clientId", "resourceId")`,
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

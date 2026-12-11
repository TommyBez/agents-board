const { Client } = require('pg')

// MCP's own additions to the database, idempotent. Run after create-auth-tables.cjs (which creates
// mcp_agent_identity) and create-oauth-tables.cjs (Better Auth's OAuth tables).
const statements = [
  // An identity is soft-deleted: its messages keep showing "<agent> via @<person>", while it leaves
  // directories and suggestions. The same name can be used again later.
  `ALTER TABLE public."mcp_agent_identity" ADD COLUMN IF NOT EXISTS "deletedAt" timestamp`,
  `CREATE INDEX IF NOT EXISTS "mcp_agent_identity_client_idx" ON public."mcp_agent_identity" ("clientId")`,

  // A grant change ends the tokens issued under the previous grant. Better Auth's refresh grant never
  // re-reads the consent, so a refresh token keeps the scopes it was issued with: after a downgrade to
  // read-only, or a revoke and reconnect, an old refresh token would mint write tokens again. When a
  // consent is created, changes its scopes or resources, or is deleted, the refresh tokens of that
  // person and client issued before it are deleted (with the opaque access tokens that reference them;
  // JWT access tokens are refused by the MCP route, which compares their iat with the consent).
  // Deleted rather than revoked: reusing a revoked refresh token makes Better Auth revoke the whole
  // family, which would take the new grant's token with it.
  `CREATE OR REPLACE FUNCTION public.bacheca_end_tokens_of_old_grant() RETURNS trigger
   LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_OP = 'DELETE' THEN
       DELETE FROM public."oauthRefreshToken"
        WHERE "userId" = OLD."userId" AND "clientId" = OLD."clientId";
       RETURN OLD;
     END IF;
     IF TG_OP = 'UPDATE'
        AND NEW."scopes" IS NOT DISTINCT FROM OLD."scopes"
        AND NEW."resources" IS NOT DISTINCT FROM OLD."resources"
        AND NEW."userId" IS NOT DISTINCT FROM OLD."userId"
        AND NEW."clientId" IS NOT DISTINCT FROM OLD."clientId" THEN
       RETURN NEW;
     END IF;
     DELETE FROM public."oauthRefreshToken"
      WHERE "userId" = NEW."userId" AND "clientId" = NEW."clientId" AND "createdAt" < NEW."updatedAt";
     RETURN NEW;
   END
   $$`,
  `DROP TRIGGER IF EXISTS "oauthConsent_end_old_tokens" ON public."oauthConsent"`,
  `CREATE TRIGGER "oauthConsent_end_old_tokens"
   AFTER INSERT OR UPDATE OR DELETE ON public."oauthConsent"
   FOR EACH ROW EXECUTE FUNCTION public.bacheca_end_tokens_of_old_grant()`,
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
  console.log('mcp: identity soft delete, grant-change trigger')
  await client.end()
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})

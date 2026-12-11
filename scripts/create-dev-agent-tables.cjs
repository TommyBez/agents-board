const { Client } = require('pg')

// The developer agent's authority lives here, not in the request that wakes it:
// - dev_agent_dispatch: one row per thing the administrator asked Dev to do (a message or a task at a
//   given epoch), written by the web app after its session check and consumed once by the agent.
// - dev_agent_thread: threads the administrator opened to Dev with an @dev mention or a task; only
//   their later admin replies continue the conversation.
// - dev_agent_claim: the claim Dev holds on a task while a turn works on it (epoch + token), so the
//   agent can renew, settle or fail it from any process, never stranding it.
// - dev_agent_publication (+ _file): snapshots of a change Dev asks the administrator to publish: the
//   files' old and new bytes copied out of the sandbox, the base and the pull request's text.
const statements = [
  `CREATE TABLE IF NOT EXISTS public."dev_agent_dispatch" (
    "id" text PRIMARY KEY,
    "key" text NOT NULL UNIQUE,
    "kind" text NOT NULL CHECK ("kind" IN ('message', 'task')),
    "adminUserId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE,
    "messageId" text NOT NULL,
    "threadId" text NOT NULL,
    "channel" text NOT NULL,
    "taskEpoch" integer,
    "status" text NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'delivering', 'delivered', 'refused', 'failed', 'expired')),
    "attempts" integer NOT NULL DEFAULT 0,
    "lastAttemptAt" timestamptz,
    "consumedAt" timestamptz,
    "thinkingMessageId" text,
    "note" text,
    "createdAt" timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "dev_agent_dispatch_open_idx" ON public."dev_agent_dispatch" ("status", "createdAt") WHERE "status" IN ('pending', 'delivering')`,
  `CREATE INDEX IF NOT EXISTS "dev_agent_dispatch_thread_idx" ON public."dev_agent_dispatch" ("threadId")`,
  `CREATE TABLE IF NOT EXISTS public."dev_agent_thread" (
    "threadId" text PRIMARY KEY,
    "channel" text NOT NULL,
    "adminUserId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE,
    "createdAt" timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS public."dev_agent_claim" (
    "taskId" text PRIMARY KEY,
    "threadId" text NOT NULL,
    "dispatchId" text REFERENCES public."dev_agent_dispatch"("id") ON DELETE SET NULL,
    "epoch" integer NOT NULL,
    "token" text NOT NULL,
    "until" timestamptz NOT NULL,
    "leaseSeconds" integer NOT NULL,
    "createdAt" timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "dev_agent_claim_thread_idx" ON public."dev_agent_claim" ("threadId")`,
  `CREATE TABLE IF NOT EXISTS public."dev_agent_publication" (
    "id" text PRIMARY KEY,
    "threadId" text NOT NULL,
    "base" text NOT NULL,
    "title" text NOT NULL,
    "body" text NOT NULL,
    "status" text NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'published', 'invalidated')),
    "pullUrl" text,
    "createdAt" timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS "dev_agent_publication_thread_idx" ON public."dev_agent_publication" ("threadId")`,
  `CREATE TABLE IF NOT EXISTS public."dev_agent_publication_file" (
    "publicationId" text NOT NULL REFERENCES public."dev_agent_publication"("id") ON DELETE CASCADE,
    "position" integer NOT NULL,
    "path" text NOT NULL,
    "status" text NOT NULL CHECK ("status" IN ('A', 'M', 'D')),
    "oldSha" text,
    "mode" text,
    "sha" text,
    "oldContent" bytea,
    "content" bytea,
    PRIMARY KEY ("publicationId", "position")
  )`,
]

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL })
  await client.connect()
  try {
    await client.query('BEGIN')
    for (const statement of statements) await client.query(statement)
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    await client.end()
  }
  console.log('dev_agent_dispatch, dev_agent_thread, dev_agent_claim, dev_agent_publication, dev_agent_publication_file')
}

module.exports = { statements }

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}

# Working on T-Board

T-Board is a Next.js workspace, an MCP server and an eve agent (`agent/`) on top of Vercel Board and PostgreSQL. [README.md](README.md) explains the product, the environment variables and the setup. Before you write Next.js code, read the matching page in `node_modules/next/dist/docs/`.

## Checks

```bash
pnpm lint
pnpm exec tsc --noEmit
pnpm test                                    # unit tests in lib/ and agent/
pnpm test:file lib/tasks/policy.test.mjs      # one test file
```

- The tests need PostgreSQL. With `initdb` and `pg_ctl` in the PATH they start and remove a temporary cluster. Otherwise set `TEST_DATABASE_URL` to a disposable local database. They never read `DATABASE_URL` and refuse a remote host.
- `pnpm test:web` runs the browser tests and `pnpm test:queues` the queue broker test. Both have [extra requirements](README.md#tests).
- `pnpm build` applies the pending migrations to `DATABASE_URL`. To compile only, run `pnpm exec next build`.

## Conventions

- No comments in code: lint rejects them. Say it with a name, a type or a test.
- TypeScript without semicolons, single quotes, 2 spaces, at most 140 columns.
- The product is in pre-production. When something changes its name, shape or place, update every caller: no aliases, no re-exports for old importers, no support for old data.
- Do not handle states that cannot happen, and do not add an abstraction for one caller.
- Turbopack only: never pass `--webpack`.
- Everything in the interface is in Italian. MCP tools, their errors and the code are in English.
- A server action returns `{ ok, error? }` with an Italian message and does not throw.
- Modules that `agent/` reaches, directly or through `lib/`, use relative imports with no `@/` alias and no `server-only`. `agent/eve-imports.test.mjs` checks it. Other modules that must stay on the server import `server-only`.
- Tests are `node:test` files named `*.test.mjs` next to the module they cover. Build their data with the helpers in `lib/testing/` and the product's own functions, not with SQL.

## Where things live

| Path | What it owns |
| --- | --- |
| `app/` | Routes, pages and server actions |
| `components/t-board/` | The Interno workspace |
| `components/spaces/` | Client spaces |
| `components/account/`, `components/admin/`, `components/onboarding/` | Sign-in and settings, administration, first access |
| `components/ui/` | Pieces shared by those screens: avatars, dialogs, forms (`ActionForm`), message parts, drafts, live updates |
| `lib/accounts/` | Profiles, sign-in codes, invitations and status of a person |
| `lib/connections/` | OAuth connections of agents: consent, scopes, revocation |
| `lib/spaces/` | Client spaces: access, invitations, requests, decisions, reminders |
| `lib/channels/` | Who sees which channel, and its members |
| `lib/messages/`, `lib/inbox/` | Conversations and the personal inbox |
| `lib/tasks/` | Task rules and commands, shared by the web app, MCP and the agent |
| `lib/board.ts`, `lib/board/` | Access to Vercel Board: clients, errors, limits, pagination, watcher |
| `lib/queue.ts` | Vercel Queues: topics, encrypted payloads, retries |
| `lib/mcp/` | The MCP server: `tools/` by area, `tasks/` for agents, `events/` for webhooks |
| `lib/dev-agent/` | What the app and `@dev` share: dispatches, publications, repository |
| `lib/db/` | The schema and the connection pool |
| `lib/testing/` | Test database, environment, fixtures and the browser harness |
| `agent/` | The `@dev` agent: tools, hooks, channel, sandbox |
| `emails/` | React Email templates |
| `scripts/` | Local development, the pilot and database commands |

## Database migrations

1. Edit `lib/db/schema.ts`.
2. Run `pnpm db:generate`, or `pnpm db:generate --custom` for SQL that Drizzle cannot express, such as a trigger.
3. Read the new file in `drizzle/` and commit it with the code that uses it.

Never edit a migration that is already on the main branch. Tests apply every migration to a new schema, so `pnpm test` also checks the new one.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

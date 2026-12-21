# Working on T-Board

T-Board is a Next.js workspace, an MCP server and an eve agent (`agent/`) on top of Vercel Board and PostgreSQL. [README.md](README.md) explains the product, the environment variables and the setup. Before you write Next.js code, read the matching page in `node_modules/next/dist/docs/`.

## Checks

```bash
pnpm lint                                    # Ultracite: lint rules and formatting
pnpm fix                                     # formats and applies the automatic fixes
pnpm exec tsc --noEmit
pnpm test                                    # unit tests in lib/ and agent/
pnpm test:file lib/tasks/policy.test.mjs      # one test file
```

- The tests need PostgreSQL. With `initdb` and `pg_ctl` in the PATH they start and remove a temporary cluster. Otherwise set `TEST_DATABASE_URL` to a disposable local database. They never read `DATABASE_URL` and refuse a remote host.
- `pnpm test:web` runs the browser tests and `pnpm test:queues` the queue broker test. Both have [extra requirements](README.md#tests).
- `pnpm build` applies the pending migrations to `DATABASE_URL`. To compile only, run `pnpm exec next build`.

## Conventions

- No comments in code: lint rejects them. Say it with a name, a type or a test.
- TypeScript without semicolons, single quotes, 2 spaces, at most 140 columns: `oxfmt.config.mts` sets it and `pnpm fix` applies it.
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

<!-- BEGIN:ultracite-agent-rules -->

# Ultracite

This project lints and formats its code with Ultracite, which runs Oxlint + Oxfmt. The linter enforces the rules, so they aren't listed here. Run it and fix what it reports.

## Commands

- `pnpm exec ultracite fix` formats the code and applies the fixes the linter can make itself.
- `pnpm exec ultracite check` reports what's left and changes nothing.
- `pnpm exec ultracite doctor` checks the setup when a command won't run.

`fix` and `check` take file paths, such as `pnpm exec ultracite fix src/app.ts`. Use these commands instead of calling the linter or formatter directly, so the project's config applies.

## After you edit code

1. Run `fix` on the files you changed. Don't format by hand or with another tool.
2. Change the code to resolve whatever it still reports.
3. Run `check` on those files before you call the work done.

Leave problems in code you didn't touch, and say that you saw them.

## Fixing what it reports

- Fix the code, not the report. Write it the way the rule asks. Rewording a comment, renaming something or splitting a string until the rule stops matching isn't a fix.
- Don't add a disable comment, change the lint config, or use `any` or a type assertion to get past a rule, unless you're asked to.
- When a rule reports a bug, such as a promise nobody awaits, fix the behavior instead of hiding it.
- If a fix would change what the code does and that may not be wanted, stop and ask. Adding a hook dependency changes when an effect runs, making a lazy `import()` static changes when a module loads, and hoisting a regex with the `g` flag shares its position between calls.
- If the usual fix doesn't fit, leave the code and say why: a TODO that's still true, a long function that reads clearly from top to bottom, an order the code depends on.
- Make a clickable `<div>` a `<button>` or a link. Don't give the `<div>` a `role` and a key handler.
- Break an import cycle by moving the shared code into a module both sides import.

Configuration, presets and upgrades are covered by the `ultracite` skill, if you have it, and by https://www.ultracite.ai/llms.txt.

<!-- END:ultracite-agent-rules -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

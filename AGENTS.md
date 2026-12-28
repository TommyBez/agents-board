# Working on T-Board

T-Board is a Next.js workspace, an MCP server and an eve agent (`agent/`) on top of Vercel Board and PostgreSQL. [README.md](README.md) explains the product, the environment variables and the setup.

## Native capabilities first

Before implementing infrastructure, check the installed Vercel Board, Eve and `@eve/board` SDKs, their bundled documentation and existing project integrations. Use native APIs when they satisfy the requirement and preserve space permissions. For custom behavior, explain the missing capability or constraint in the PR and cover it with a regression test.

## Checks

```bash
pnpm fix                                      # formats and applies the automatic fixes
pnpm lint                                     # Ultracite with types, plus the project's rules in lint/
pnpm exec tsc --noEmit
pnpm test                                     # unit tests, project structure and lint rules
pnpm test:file lib/tasks/permissions.test.mjs # one test file
```

- The tests need PostgreSQL: with `initdb` and `pg_ctl` in the PATH they start a temporary cluster, otherwise set `TEST_DATABASE_URL` to a disposable local database.
- `pnpm build` applies the pending migrations to `DATABASE_URL`. To compile only, run `pnpm exec next build`.
- Fix what a check reports in the code. Do not disable the rule, change its configuration, or hide the problem with an assertion or `void`. When the fix changes what the code does, such as a new hook dependency, say so.

## Self-verification

- `pnpm verify:screen --list` lists the seeded screens; `pnpm verify:screen <scenario>` opens one, saves screenshots at 1440 and 390 pixels in `.verify/` and exits with 1 when something is wrong.
- `pnpm test:web:file tests/web/<journey>.test.mjs` runs one browser journey.
- For a bug, record the failure first. Put the same command before and after the fix in the pull request.

## Conventions

- The product is in pre-production. When something changes its name, shape or place, update every caller: no aliases, no re-exports for old importers, no support for old data.
- Do not handle states that cannot happen, and do not add an abstraction for one caller.
- Code has no comments. Say it with a name, a type or a test.
- Everything in the interface is in Italian, including the errors of server actions. MCP tools, their errors and the code are in English.
- Modules that `agent/` reaches, directly or through `lib/`, use relative imports with no `@/` alias and no `server-only`. Other server modules import `server-only`.
- Tests are `*.test.mjs` files next to the module they cover. Build their data with `lib/testing/` and the product's own functions.
- When you change anything in `plugins/t-board/`, raise `version` in both of its manifests: installed plugins update only when it changes.
- After you edit `lib/db/schema.ts`, run `pnpm db:generate` (`--custom` for a trigger), read the new file in `drizzle/` and commit it. Never edit a migration that is on the main branch.

## Where things live

| Path                                         | What it owns                                                                              |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `components/t-board/`, `components/spaces/`  | The screens of every space; its access, members and menu                                  |
| `components/ui/`                             | Pieces shared by those screens: forms (`ActionForm`), message parts, drafts, live updates |
| `lib/tasks/`                                 | Task rules and commands, questions and decisions, for the web app, MCP and the agent      |
| `lib/dev-agent/`, `agent/`                   | What the app and `@dev` share: dispatches, claims, repository; the agent itself           |
| `lib/spaces/`                                | Spaces, members and invitations                                                           |
| `lib/accounts/`, `lib/connections/`          | Profiles, sign-in codes and public requests; OAuth connections of agents                  |
| `lib/board.ts`, `lib/board/`, `lib/queue.ts` | Access to Vercel Board; Vercel Queues with encrypted payloads                             |
| `lib/mcp/`                                   | The MCP server: `tools/` by area, `tasks/` for agents, `events/` for webhooks             |
| `plugins/t-board/`                           | The plugin for Claude Code and Agent Plugins: skills on top of the MCP server             |
| `docs/statecharts.md`                        | What a person sees of requests, decisions and `@dev` tasks, state by state                |

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

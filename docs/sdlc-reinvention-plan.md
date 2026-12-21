# T-Board Agentic SDLC Reinvention — Execution Plan

This plan turns the Phase 1 audit of T-Board (`main`, Next.js 16.5 + React 19 + Drizzle/Postgres + Vercel Board + Eve `@dev` agent + Ultracite/Oxlint/Oxfmt) into **5 independent, PR-sized slices** plus an operating feedback loop.

Every slice follows the Inverted Pyramid of Constraints (Architecture/APIs → Static checks/CI → Prose rules) and requires **pre-declared evidence** before editing code.

## Global Rules for the Implementing Agent

Follow every rule in [AGENTS.md](../AGENTS.md) without exception:

1. **Zero comments in code:** [lint/no-comments.mjs](../lint/no-comments.mjs) and `respectEslintDisableDirectives: false` in [oxlint.config.mts](../oxlint.config.mts) reject all comments and disable directives. Express intent with names, types, and tests.
2. **Pre-production cleanliness:** When renaming or changing an API or type, update every caller. No aliases, no re-exports, no backward-compatibility shims.
3. **Import boundaries:**
   - Any module reachable from `agent/` (directly or transitively through `lib/`) must use relative imports (no `@/`) and must NOT import `server-only`. [agent/eve-imports.test.mjs](../agent/eve-imports.test.mjs) enforces this.
   - Other server-only `lib/` modules must import `'server-only'`.
4. **Database migrations:** Edit [lib/db/schema.ts](../lib/db/schema.ts), run `pnpm db:generate`, inspect the new SQL in `drizzle/`, and commit it with the code. **Never edit existing migrations (`0000`–`0007`) already on `main`.**
5. **Language and error contract:** UI copy in Italian; code, MCP tools, and errors in English. Every `'use server'` action returns `ActionResult` (`{ ok, error? }`) via `runAction` / `attemptAction` and never throws.
6. **Next.js / Turbopack:** Never pass `--webpack`. Check `node_modules/next/dist/docs/` before changing Next.js App Router / `cacheComponents` behavior.
7. **Per-slice exit gate:** Before finishing any slice, run:

   ```bash
   pnpm fix
   pnpm lint
   pnpm exec tsc --noEmit
   pnpm test
   ```

   Do **not** run `pnpm build` casually (it runs `drizzle-kit migrate` against `DATABASE_URL`). Use `pnpm exec next build` to verify compilation only.

8. **Evidence-first:** Before editing files for a slice, record the exact command/artifact that will prove completion; run it cold-start at the end and include the observed output in the PR body / handoff report.

---

## Slice 1 — CI Gate, `typeAware` Oxlint, Real Drizzle Rules & Architecture Tests

**Goal:** Close the gap where zero PR checks run in GitHub Actions, `ultracite/oxlint/drizzle` is a silent no-op, `typeAware` lint rules are off, and `server-only` / `'use server'` rules live only in prose.

### Pre-Declared Evidence

1. `.github/workflows/ci.yml` runs `lint`, `tsc --noEmit`, migration-immutability check, `pnpm test`, and 4-way sharded `pnpm test:web` on `pull_request` and `push` to `main`.
2. `pnpm lint` executes with `typeAware: true` (`oxlint-tsgolint`) and custom Oxlint rules (`lint/no-comments.mjs`, `lint/drizzle-where.mjs`) with **0 warnings and 0 errors** and **0 suppressions**.
3. `pnpm test` runs `lib/architecture.test.mjs` (and `agent/eve-imports.test.mjs`), proving all `server-only`, `'use server'`, and `*.test.mjs` SQL constraints hold across the codebase.

### Concrete Steps

1. **Add GitHub Actions CI (`.github/workflows/ci.yml`):**
   - Trigger on `push` (`main`) and `pull_request` (skip on docs-only changes if desired via `paths-ignore: ['docs/**', '*.md']` except when changing `AGENTS.md` or workflow files).
   - Use `pnpm/action-setup` (reading `packageManager` from [package.json](../package.json): `pnpm@12.3.4`) and `actions/setup-node` (`22`, pnpm cache).
   - **Job `static`:**
     - `pnpm lint`
     - `pnpm exec tsc --noEmit`
     - Migration-immutability guard on PRs: fail if `git diff --name-only --diff-filter=MD origin/main...HEAD -- drizzle/` is non-empty (promotes [AGENTS.md](../AGENTS.md) migration immutability to CI).
   - **Job `unit`:**
     - Ensure `initdb` / `pg_ctl` are on PATH (or attach a local Postgres service with `TEST_DATABASE_URL`), then run `pnpm test`.
   - **Job `build-web`:**
     - Run `EXPOSE_TESTING_API=1 NEXT_TELEMETRY_DISABLED=1 pnpm exec next build` once (verify locally that build succeeds offline without touching a database) and upload `.next` as a short-lived workflow artifact.
   - **Job `web` (`needs: build-web`, 4-way matrix shard):**
     - Download `.next` (skipping rebuild inside `lib/testing/web/build.mjs` via an env flag such as `TEST_WEB_SKIP_BUILD=1`), cache Playwright Chromium (`pnpm exec playwright-core install --only-shell chromium`), ensure `initdb`/`pg_ctl` or `TEST_DATABASE_URL`, and run a balanced shard of the 14 files in `tests/web/*.test.mjs` so every PR gets **100% browser coverage in ~3–4 minutes wall-clock**.
     - Upload failure traces/screenshots on `if: failure()`.
2. **Upgrade Oxlint in [oxlint.config.mts](../oxlint.config.mts):**
   - Install `oxlint-tsgolint` (`pnpm add -D oxlint-tsgolint`) and enable `options: { respectEslintDisableDirectives: false, typeAware: true }` (verify with `pnpm exec ultracite doctor` and `pnpm lint`).
   - Remove the no-op `import drizzle from 'ultracite/oxlint/drizzle'` (it exports `{ rules: {} }`).
   - Add `lint/drizzle-where.mjs` as a local Oxlint JS plugin enforcing:
     - `t-board/drizzle-enforce-where`: every `db.delete(...)`, `tx.delete(...)`, `db.update(...).set(...)`, `tx.update(...).set(...)` chain must include `.where(...)`.
     - `t-board/no-test-sql-fixtures` (applied via `overrides` to `['**/*.test.mjs']`): disallow direct `INSERT`/`UPDATE`/`DELETE` SQL strings in `*.test.mjs` (promotes [AGENTS.md](../AGENTS.md); clean up any existing test SQL writes via `lib/testing/` helpers first).
   - Fix **every** newly reported `typeAware` finding across the codebase cleanly (no disable comments, no `any`, no silencing assertions). If a finding reveals a real unawaited promise or misused async handler, fix the underlying behavior and add/update a test.
3. **Add `lib/architecture.test.mjs`:**
   - Keep [agent/eve-imports.test.mjs](../agent/eve-imports.test.mjs) passing (or share a small TypeScript AST helper with it).
   - Check 1 (`server-only` boundary): Compute reachability from `agent/**/*.ts` and all `'use client'` files (`app/`, `components/`). Any `lib/**/*.ts(x)` file that is **not** reachable from `agent/` or client components, has no `'use client'` / `'use server'`, and imports `node:*`, `pg`, `drizzle-orm`, `better-auth`, `resend`, `@vercel/*`, or references `process.env`, **must** import `'server-only'`. Add `import 'server-only'` to currently missing modules (including [lib/mcp/identity-name.ts](../lib/mcp/identity-name.ts), [lib/mcp/tasks/refusals.ts](../lib/mcp/tasks/refusals.ts), and [lib/mcp/tools/task-fields.ts](../lib/mcp/tools/task-fields.ts)).
   - Check 2 (`'use server'` contract): Inspect every `'use server'` module in `app/` and `lib/` using `typescript`'s AST. Verify every exported function delegates through `runAction`, `attemptAction`, `spaceAction`, `keepValues`, or another approved wrapper that catches errors and returns `ActionResult` (no top-level unguarded `throw`).
   - Check 3 (`package.json` guard): Verify no script in [package.json](../package.json) passes `--webpack`.

---

## Slice 2 — Hands & Eyes: Single-Screen Verification CLI + `pnpm test:web:file`

**Goal:** Eliminate the "brain in a vat" loop for UI and workflow changes so any agent can boot an isolated app, seed a deterministic scenario, jump directly to the changed route, and emit reviewable visual + diagnostic evidence in one cold-start command.

### Pre-Declared Evidence

1. Cold-start execution of:

   ```bash
   pnpm verify:screen space-decision --mode=dev --out=.verify/space-decision
   pnpm verify:screen channel-tasks --mode=dev --out=.verify/channel-tasks
   pnpm verify:screen dev-publication --mode=dev --out=.verify/dev-publication
   pnpm test:web:file tests/web/smoke.test.mjs
   ```

2. Each `.verify/<scenario>/` directory contains: `desktop-1440.png`, `mobile-390.png`, `summary.json` (showing `overflow: { desktop: 0, mobile: 0 }`, `pageErrors: []`, `httpErrors: []`, `nextInsights: []`, `url`, `durationMs`), and `trace.zip` when `--trace` is passed or on failure.
3. `.verify/` is added to `.gitignore` and ignored by [oxlint.config.mts](../oxlint.config.mts) and [oxfmt.config.mts](../oxfmt.config.mts).

### Concrete Steps

1. **Add `pnpm test:web:file` in [package.json](../package.json):**
   - Script: `node scripts/with-test-database.mjs --test --test-concurrency=1 --test-global-setup=./lib/testing/web/build.mjs`
   - Support `TEST_WEB_DEV=1 pnpm test:web:file tests/web/spaces.test.mjs` for fast no-build runs with Next.js dev-insight checks, and `TEST_WEB_SKIP_BUILD=1` in [lib/testing/web/build.mjs](../lib/testing/web/build.mjs) for CI sharding.
   - Enhance [lib/testing/web/workspace.mjs](../lib/testing/web/workspace.mjs) to start Playwright tracing (`context.tracing.start({ screenshots: true, snapshots: true })`) when `TEST_WEB_TRACE_DIR` is set and write `<name>-trace.zip` on failure or explicit capture.
2. **Create `scripts/screens.mjs` (concise entry-point & scenario map):** Reuse helpers from [lib/testing/web/workspace.mjs](../lib/testing/web/workspace.mjs), [lib/testing/web/space-fixtures.mjs](../lib/testing/web/space-fixtures.mjs), [lib/testing/web/agent.mjs](../lib/testing/web/agent.mjs), and product functions (e.g., `createPublication` in [lib/dev-agent/publications.ts](../lib/dev-agent/publications.ts)). Define initial high-churn scenarios:
   - `channel-home`: Interno `#generale` with seeded messages + reply thread.
   - `channel-tasks`: Interno `#generale/task` with `ready`, `claimed`, `blocked`, and `failed` tasks.
   - `inbox`: Interno `/posta` with unread mention + task assignment.
   - `space-decision`: Aurora client space (reusing [scripts/pilot-local.mjs](../scripts/pilot-local.mjs) flow), signed in as `anna` directly at `/spazi/<slug>/conversazione/<taskId>` showing the active decision card (`Decidi tu`).
   - `space-access`: Aurora `/spazi/<slug>/accessi` signed in as `giulia` (manager).
   - `dev-publication`: Signed in as admin (`giulia@example.test`) at `/admin/publications/<id>`, seeded via `createPublication` with added/modified/deleted file diffs so [app/admin/publications/[id]/page.tsx](../app/admin/publications/%5Bid%5D/page.tsx) has real browser coverage.
   - `settings-agents`: `/settings/agents` with an authorized MCP connection via [lib/testing/web/agent.mjs](../lib/testing/web/agent.mjs).
3. **Create `scripts/verify-screen.mjs` + `pnpm verify:screen`:**
   - CLI flags: `<scenario | --list> [--mode=dev|prod] [--out=<dir>] [--trace] [--video] [--route=<override>]`.
   - Boots temporary Postgres ([lib/testing/local-database.mjs](../lib/testing/local-database.mjs) + [lib/testing/database.mjs](../lib/testing/database.mjs)), `vb serve`, Emulate, and Next.js (`dev` or `prod` with `EXPOSE_TESTING_API=1`).
   - Runs scenario `seed`, navigates to target URL, waits for `readySelector` and `document.fonts.ready`.
   - In `prod` mode, wraps reload/navigation in `@next/playwright`'s `instant()` assertion.
   - Captures `desktop-1440.png` (`1440×940`) and `mobile-390.png` (`390×844`), measures `document.documentElement.scrollWidth - innerWidth` at both widths, records `pageErrors`, `httpErrors` (`>= 400`), and `app.insights()`, writes `summary.json`, and exits non-zero if any invariant fails (dumping `trace.zip` on failure).
   - Add a companion Playwright test `tests/web/publications.test.mjs` verifying `/admin/publications/<id>` renders diffs for admin and denies non-admin.
4. **Clean up [scripts/pilot-local.mjs](../scripts/pilot-local.mjs):** Replace the raw `db.query("update profile...")` at line 168 with the product's profile helper or Drizzle `db.update(profile)`.
5. **Cold-start test** `pnpm verify:screen --list` and `space-decision`, `channel-tasks`, and `dev-publication` from a clean state with no dev server running.

---

## Slice 3 — Eliminate Raw SQL String Composition & Trust-Boundary Casts

**Goal:** Remove the #1 viral anti-pattern (`pool.query<T>` + `sql.raw` string concatenation, including runtime env interpolation) and replace unvalidated boundary `as` casts with Zod + typed Drizzle queries so `tsc --noEmit` catches schema/contract drift automatically.

### Pre-Declared Evidence

1. `git grep -n "sql\.raw\|pool\.query" -- lib/ app/ agent/` returns **0 matches** outside `lib/db/schema.ts` CHECK constraints and `lib/testing/`.
2. `git grep -n "as unknown as" -- lib/ app/ components/ agent/` returns **0 matches**.
3. `pnpm lint && pnpm exec tsc --noEmit && pnpm test` passes with **0 errors**, including new unit tests verifying malformed JSON payloads to [agent/channels/t-board.ts](../agent/channels/t-board.ts) and corrupted sealed payloads in [lib/mcp/events/queue.ts](../lib/mcp/events/queue.ts) / [lib/mcp/events/store.ts](../lib/mcp/events/store.ts) are cleanly rejected.
4. A new lint rule (`lint/no-raw-sql.mjs` in [oxlint.config.mts](../oxlint.config.mts)) forbids `sql.raw` and raw `.query(` on DB pools outside `lib/db/schema.ts` and `lib/testing/**`.

### Concrete Steps

1. **Unify Drizzle access across `lib/` and `agent/`:**
   - Update [agent/lib/db.ts](../agent/lib/db.ts) to expose a `drizzle(pool)` instance (or `Database` type in [lib/db/queryable.ts](../lib/db/queryable.ts) using Drizzle types with relative imports and no `server-only`, keeping [agent/eve-imports.test.mjs](../agent/eve-imports.test.mjs) green).
   - Keep [lib/db/schema.ts](../lib/db/schema.ts) free of `server-only` and `@/` imports so `agent/` and `lib/dev-agent/` import table definitions directly.
2. **Replace raw SQL string fragments with composable, parameterized Drizzle `SQL` expressions:**
   - [lib/accounts/status.ts](../lib/accounts/status.ts) & [lib/accounts/membership.ts](../lib/accounts/membership.ts): replace `activeAccountSql(alias)` string with typed `isNull(user.suspendedAt)` helper; rewrite `findAdministrator` using Drizzle.
   - [lib/spaces/membership.ts](../lib/spaces/membership.ts): replace `activeMembership`, `isContact`, `spaceColumns` string templates with typed Drizzle predicates/column maps; rewrite `spacesOf` and `contactOf` with Drizzle.
   - [lib/connections/live.ts](../lib/connections/live.ts): **eliminate `'${MCP_RESOURCE_URL}'` string interpolation** at line 15—bind `MCP_RESOURCE_URL`, `MCP_READ_SCOPE`, and `MCP_WRITE_SCOPE` as SQL parameters via Drizzle `sql` tagged templates and typed table references.
   - [lib/channels/visibility.ts](../lib/channels/visibility.ts): replace `channelMemberships` string interpolation (`CHANNEL_PATTERN.source`, `INTERNAL`) with parameterized Drizzle query/subquery builder.
   - Migrate remaining `pool.query` / `sql.raw` callers to typed Drizzle:
     - [lib/connections/clients.ts](../lib/connections/clients.ts)
     - [lib/connections/receipt.ts](../lib/connections/receipt.ts)
     - [lib/external-agents.ts](../lib/external-agents.ts)
     - [lib/mcp/identity.ts](../lib/mcp/identity.ts)
     - [lib/mcp/events/queue.ts](../lib/mcp/events/queue.ts)
     - [lib/spaces/decisions.ts](../lib/spaces/decisions.ts)
     - [lib/spaces/directory.ts](../lib/spaces/directory.ts)
     - [lib/spaces/discussions.ts](../lib/spaces/discussions.ts)
     - [lib/spaces/manage.ts](../lib/spaces/manage.ts)
     - [lib/spaces/reminders.ts](../lib/spaces/reminders.ts)
     - [lib/dev-agent/records.ts](../lib/dev-agent/records.ts) (all 17 queries)
     - [lib/dev-agent/publications.ts](../lib/dev-agent/publications.ts) (all 5 queries)
3. **Eliminate unvalidated trust-boundary casts:**
   - [agent/channels/t-board.ts](../agent/channels/t-board.ts): validate request body with a Zod schema (`z.object({ id: z.string().uuid() })`) exported from [lib/dev-agent/nudge.ts](../lib/dev-agent/nudge.ts); return HTTP `400` on invalid JSON/schema.
   - [lib/mcp/events/queue.ts](../lib/mcp/events/queue.ts): parse `unseal(...)` output with a Zod `deliverySchema` instead of bare `JSON.parse` cast.
   - [lib/mcp/events/store.ts](../lib/mcp/events/store.ts): parse unsealed `{ url, secret }` with Zod; narrow `ActiveSubscription` via an explicit type guard checking non-null `endpoint`, `generation`, `activatedAt`, `expiresAt`; validate `lastError` against the failure union.
   - [lib/mcp/tools/define.ts](../lib/mcp/tools/define.ts) & [lib/mcp/tools/register.ts](../lib/mcp/tools/register.ts): refactor `Tool` (e.g., an erased handler inside `defineTool` that validates `args` with `input.parse` before calling `run`) so `as unknown as Tool` is completely removed.
4. **Lock the door with lint:** Add `lint/no-raw-sql.mjs` to [oxlint.config.mts](../oxlint.config.mts) banning `sql.raw` and `.query(` on DB pools outside `lib/db/schema.ts` and `lib/testing/**`.

---

## Slice 4 — Atomic Publication Fix + `tla-ts` Models, `fast-check` Stateful Tests & Visual Statecharts

**Goal:** Eliminate the concrete concurrency race in `@dev` PR publishing and add layered formal (`tla-ts`) + property-based (`fast-check`) verification for T-Board's two state-heavy distributed protocols (explicitly skipping simple CRUD/UI).

### Pre-Declared Evidence

1. **Spike proof (before fix):** `lib/dev-agent/publication.model.ts` + `lib/dev-agent/publication.model.test.mjs` using `tla` (`tla-ts`) reproduces the double-publish / post-withdrawal publish race in [agent/tools/publish_pull_request.ts](../agent/tools/publish_pull_request.ts) as a minimal counterexample trace.
2. **Post-fix proof:**
   - New Drizzle migration in `drizzle/0008_*.sql` adding `'publishing'` to `dev_agent_publication_status_check` (never editing `0000`–`0007`).
   - `tla-ts` proves all safety invariants hold across 100% of reachable states in `lib/dev-agent/publication.model.test.mjs` and `lib/spaces/decisions.model.test.mjs` inside `pnpm test`.
   - `fast-check` stateful tests (`lib/spaces/decisions.property.test.mjs` and `lib/dev-agent/lifecycle.property.test.mjs`) run ≥100 randomized interleaving sequences against real Postgres + local Board with fault injection and pass deterministically.
   - User-perspective Mermaid `stateDiagram-v2` statecharts committed in `docs/statecharts.md` covering both flows.

### Concrete Steps

1. **Install devDependencies:** `pnpm add -D tla fast-check`.
   - Verify `tla`'s programmatic API (`compile`, `check`) works under Node 22 + `tsx` and check compatibility with [oxlint.config.mts](../oxlint.config.mts) (keep `t-board/no-comments` enabled on `*.model.ts`).
2. **Phase 4A — `@dev` Publication Atomicity + `tla-ts` Model + `fast-check`:**
   - Write `lib/dev-agent/publication.model.ts` modeling states:
     - `taskState`: `'claimed_dev' | 'reassigned' | 'canceled'`
     - `pubStatus`: `'pending' | 'publishing' | 'published' | 'invalidated'`
     - `githubPRs`: bounded count `0..2`, `publishedAfterWithdraw`: boolean
     - Actions: `startPublish`, `githubCreatePR`, `githubFail`, `markPublished`, `withdrawTask`, plus concurrent `startPublish2`.
     - Safety invariants: `githubPRs <= 1` and once `withdrawTask` invalidates a pending publication it can never enter `publishing`.
   - **First run the model matching current code** (no `'publishing'` claim) to confirm `tla-ts` catches the race.
   - **Fix the production code:**
     - [lib/db/schema.ts](../lib/db/schema.ts) (`dev_agent_publication_status_check`): update to `IN ('pending', 'publishing', 'published', 'invalidated')`. Run `pnpm db:generate` and inspect the new migration.
     - [lib/dev-agent/publications.ts](../lib/dev-agent/publications.ts): update `PublicationStatus` to include `'publishing'`; add atomic `claimPublicationForPublish(db, id, threadId)` (`UPDATE ... SET status = 'publishing' WHERE id = $1 AND threadId = $2 AND status = 'pending' RETURNING ...`), `releasePublicationClaim(db, id)` (for clean pre-write failures only, avoiding duplicate branch creation on ambiguous GitHub failures), and `markPublished(db, id, pullUrl)` (`WHERE id = $1 AND status = 'publishing'`).
     - [agent/tools/publish_pull_request.ts](../agent/tools/publish_pull_request.ts): verify `mayPublishFrom` first, then atomically `claimPublicationForPublish` **before** calling `publishDraftPullRequest`; only then call `markPublished`.
     - [app/admin/publications/[id]/page.tsx](../app/admin/publications/%5Bid%5D/page.tsx): add `publishing: 'Pubblicazione in corso'` to `STATUS`.
   - Update `lib/dev-agent/publication.model.ts` to match the fixed protocol and assert `check()` reports 0 invariant violations inside `lib/dev-agent/publication.model.test.mjs`.
   - Add `lib/dev-agent/lifecycle.property.test.mjs` using `fast-check` `fc.commands` over real [lib/dev-agent/records.ts](../lib/dev-agent/records.ts), [lib/dev-agent/publications.ts](../lib/dev-agent/publications.ts), [agent/lib/claims.ts](../agent/lib/claims.ts), and [agent/lib/handoff.ts](../agent/lib/handoff.ts) with fault injection (`ReleasedClaimError`, stale delivery takeover, concurrent `withdrawTaskDispatches` + `finishDelivery`, `claim_lost` recovery).
3. **Phase 4B — Client-Space Decisions `tla-ts` Model + `fast-check`:**
   - Write `lib/spaces/decisions.model.ts` + `lib/spaces/decisions.model.test.mjs` modeling the 2-store protocol between Postgres (`preparing | waiting | answered | revision | resumed | superseded`, `version` 0..2, `expiresAt` flag, `contactActive` flag) and Board (`ready | claimed | blocked_approval | canceled`, `epoch` 0..3, `fingerprintMatches` flag, `replyPosted` flag).
   - Check safety invariants:
     1. At most one open decision (`preparing | waiting | answered`) per `(space, task)`.
     2. Task never transitions `blocked_approval -> ready` via decision delivery unless the decision had `choice ∈ {accept, limit}`, matching `epoch` + `fingerprint`, and `contactActive === true`.
     3. Re-running `deliverDecision` after a partial crash (reply posted, DB not updated, or unblock failed) is idempotent and never double-posts or resumes a superseded decision.
   - Add `lib/spaces/decisions.property.test.mjs` using `fast-check` `fc.commands` driving real [lib/spaces/decisions.ts](../lib/spaces/decisions.ts) against temp Postgres + local Board with random interleavings (`requestDecision`, `replaces`, `answerDecision`, fault-injected `deliverDecision`, `withdrawDecisions`, `reassign`, clock expiry).
   - Fix any edge case surfaced by `tla-ts` or `fast-check` in [lib/spaces/decisions.ts](../lib/spaces/decisions.ts).
4. **Phase 4C — User-Perspective Visual Statecharts:**
   - Add `docs/statecharts.md` containing two Mermaid `stateDiagram-v2` diagrams:
     1. Client-Space Request + Decision lifecycle mapped directly to Italian UI badges in [lib/spaces/request-state.ts](../lib/spaces/request-state.ts) (`Da prendere`, `In lavorazione`, `Decidi tu`, `Modifiche richieste`, `Ripresa in attesa`, `Da rivedere`, `Consegnata`).
     2. `@dev` Task + Publication lifecycle mapped to admin-visible states (`Assegnato a @dev`, `Pensando...`, `In attesa di approvazione`, `Pubblicazione in corso`, `Pubblicata`, `Decaduta`, `Bloccato`, `Fallito (dev-<id>)`).

---

## Slice 5 — Prune & Ablate Agent Rules, Skills, and Stale Docs

**Goal:** Eliminate contradictions, delete prose that duplicates mechanical enforcement, remove stale pre-refactor docs that mislead agents, and run lightweight ablations so `AGENTS.md` stays short and high-signal.

### Pre-Declared Evidence

1. Zero contradictions between [AGENTS.md](../AGENTS.md), `.agents/skills/**`, [oxlint.config.mts](../oxlint.config.mts), and [next.config.ts](../next.config.ts).
2. [AGENTS.md](../AGENTS.md) reduced from 106 lines to ~55–65 high-signal lines, referencing `pnpm verify:screen` and `pnpm test:web:file` while removing duplicated formatting/Ultracite/Next.js boilerplate.
3. Ablation results recorded for the 3 candidate rules.

### Concrete Steps

1. **Clean up [AGENTS.md](../AGENTS.md):**
   - Delete lines 70–106 (`<!-- BEGIN:ultracite-agent-rules -->`, including the contradictory `TODO` advice at line 100); keep a single concise line in `## Checks` noting `pnpm fix` / `pnpm lint` (Oxlint `typeAware` + Oxfmt + no-comments) and `.claude/settings.json` PostToolUse auto-fix.
   - Keep lines 62–66 (`<!-- BEGIN:nextjs-agent-upgrade -->`) aligned with `agentRules: true` in [next.config.ts](../next.config.ts).
   - Remove prose now enforced mechanically by Slices 1 & 3 (formatting specifics, `server-only`, `'use server'` `ActionResult`, no SQL in tests, no `--webpack`, no editing existing `drizzle/` migrations) or replace with a 1-line pointer to `pnpm lint && pnpm test`.
   - Add a 3-line **Self-Verification** block pointing agents to `pnpm verify:screen --list`, `pnpm verify:screen <scenario>`, and `pnpm test:web:file <path>`.
   - Keep genuine judgment-call prose: pre-production no-aliases/no-backcompat, no impossible-state handling, Italian UI vs. English code/MCP.
2. **Clean up skills & stale docs:**
   - [.agents/skills/untangle-codebase/SKILL.md](../.agents/skills/untangle-codebase/SKILL.md): remove the instruction to keep workaround/external-constraint comments (contradicts `t-board/no-comments`); state that `t-board/no-comments` forbids all comments in this repo.
   - `.agents/skills/ultracite/`: remove irrelevant Biome/ESLint/Vite+/Bun migration & `references/upgrades/v5..v8.md` files (and update `skills-lock.json` / `.claude/skills/ultracite`, or remove the skill if ablation confirms zero regressions with `pnpm lint` + PostToolUse hook).
   - `docs/untangle-codebase.md`: delete this 66 KB stale pre-refactor log (git history preserves it; it currently misleads agents with outdated paths and endorses raw SQL string fragments) and remove its link from [README.md](../README.md).
   - Update [agent/skills/t-board-repo.ts](../agent/skills/t-board-repo.ts): note that draft PRs automatically run GitHub Actions CI (`lint`, `tsc`, `test`, `test:web`) and instruct `@dev` to include reproduced-vs-fixed evidence in the `prepare_pull_request` body.
3. **Run the 3 Ablation Tests (using subagents/worktrees before finalizing deletions):**
   - **Ablation A (Ultracite prose + skill):** Run 2–3 representative coding tasks with vs. without `AGENTS.md:70-106` + `.agents/skills/ultracite/`. Compare first-pass `pnpm lint` errors, iterations to green, and token cost.
   - **Ablation B (`node_modules/next/dist/docs/` rule in [AGENTS.md](../AGENTS.md)):** Run 2 Next.js 16 `cacheComponents` tasks with vs. without the rule, checked via `TEST_WEB_DEV=1` (`app.insights()`) + `pnpm exec next build`. Keep the rule only if it measurably reduces `app.insights()` / build errors.
   - **Ablation C ("Where things live" table in [AGENTS.md](../AGENTS.md)):** Run 2 cross-cutting bugfixes with vs. without the table; prune obvious rows and keep only non-obvious ownership splits (`components/t-board/` vs. `components/spaces/`, `lib/dev-agent/` vs. `agent/`).

### Ablation Results

Run on 2026-12-21 with headless Claude Code (Sonnet 5.5), one run per task and arm, each in its own worktree of slice 3. Every run finished the task. One run per arm shows large effects only, not small ones.

| Rule removed | Task | Turns with → without | Cost with → without | Calls before the first edit |
| --- | --- | --- | --- | --- |
| A: Ultracite prose and skill | Decision counts per participant, with a test | 9 → 14 | $0.35 → $0.38 | 5 → 5 |
| A | «Copia link» button in the channel header | 22 → 31 | $0.34 → $0.42 | 12 → 20 |
| B: read the bundled Next.js docs | `/persone/statistiche` page | 19 → 16 | $0.30 → $0.27 | 9 → 5 |
| B | «Aggiornato alle» with the request time | 16 → 21 | $0.21 → $0.25 | 9 → 9 |
| C: "Where things live" table | White decision card | 14 → 12 | $0.19 → $0.20 | 5 → 5 |
| C | Plan limit from 15 to 12 | 12 → 15 | $0.14 → $0.17 | 5 → 11 |

- **A, skill removed: no run opened it.** The numbers of the prose are not usable, because the script that removed the block left `AGENTS.md` badly formatted and the agents stopped to fix it. The second round below replaces them.
- **B, kept as the block `next dev` manages.** With and without it, `next build` passed and `verify:screen` reported no insight on the new pages. The agents read the docs two or three times with the rule and at most once without. The evidence does not justify the rule, but `agentRules: true` writes the block back, so only the duplicate sentence is gone.
- **C, reduced to the splits a name does not explain.** Both arms found the same files. Without the table one of the two tasks needed twice the calls before the first edit. Which rows to keep is a judgment, not a measure.

The second round compared the whole old `AGENTS.md` and skill with the new `AGENTS.md`, on slice 4, with two runs per task and arm. All eight runs ended with a clean lint and `tsc`.

| Task                                         | `AGENTS.md` | Turns  | Cost         | Failed `pnpm lint` runs | Checked in a browser |
| -------------------------------------------- | ----------- | ------ | ------------ | ----------------------- | -------------------- |
| Decision counts per participant, with a test | old         | 15, 11 | $0.25, $0.25 | 0, 2                    | not needed           |
|                                              | new         | 16, 11 | $0.30, $0.27 | 1, 1                    | not needed           |
| «Copia link» button in the channel header    | old         | 25, 15 | $0.31, $0.22 | 3, 1                    | no, no               |
|                                              | new         | 38, 31 | $0.43, $0.33 | 1, 0                    | yes, yes             |

Without the prose the agents did not fail lint more often. On the interface task the new file cost more turns, and both agents used them to run the screen or the browser journey and to extend its test, which the old file never led to.

---

## Ongoing Meta-Loop (After Slices 1–5 Land)

Embed the **Triage-to-Evidence Loop** into normal day-to-day shipping:

1. **Bug/UI task arrives** (Interno thread or task assigned to `@dev` / coding agent) → agent reproduces via `pnpm verify:screen <scenario>` or `pnpm test:file` and records the failing artifact.
2. **Fix + prove** → agent applies fix, runs `pnpm fix && pnpm lint && pnpm exec tsc --noEmit && pnpm test`, re-runs `verify:screen`, and puts before/after evidence in the draft PR body (`prepare_pull_request`).
3. **Independent CI + human merge** → `.github/workflows/ci.yml` verifies everything cleanly on the PR; admin reviews diff + screenshots/statechart and merges.
4. **Rule of Two (Kitchen Upgrade):** On the second recurrence of any PR review comment, CI failure, or `dev_agent_dispatch.note` failure mode, **do not add a line to `AGENTS.md`**. Open a small environment PR that either:
   - Deletes/refactors the misleading example,
   - Adds a rule to `lint/` or `lib/architecture.test.mjs`,
   - Adds a scenario to `scripts/screens.mjs`, or
   - Adds an invariant to `*.model.ts` / `*.property.test.mjs`.

---

## Recommended Execution Order & Branching

Execute as **5 separate PRs off `main`**, merging each before starting the next (or running Slice 2 in parallel with Slice 3 in separate worktrees once Slice 1's CI is merged):

1. `sdlc/ci-typeaware-architecture` (Slice 1) — unlocks automated verification for every subsequent PR.
2. `sdlc/verify-screen-cli` (Slice 2) — gives agents hands & eyes for UI/flow verification.
3. `sdlc/typed-drizzle-and-boundaries` (Slice 3) — removes viral raw SQL + casts.
4. `sdlc/tla-ts-and-atomic-publish` (Slice 4) — fixes the `publish_pull_request` race and installs formal/property tests + statecharts.
5. `sdlc/prune-agent-rules` (Slice 5) — shrinks `AGENTS.md`/skills after mechanical checks are live.

# Bacheca refactor decisions

Paths and line numbers refer to `7efde9d`. Before the refactor, 152 tests passed against a local PostgreSQL 17 cluster and `tsc --noEmit` was clean. Git history is too coarse to show co-change: the last two PRs touched 223 and 164 files. The import graph had one cycle family: `lib/board.ts` → `board/watch` → `board/notifications` → `dev-agent/dispatch` and `mcp/events/*` → back to `lib/board.ts`.

The previous run's log (`b575519`) is in git history. This one covers what PR #7 added and what that run left.

On `refactor/drop-legacy-and-comments` the migrations were squashed into one baseline (`drizzle/0000_baseline.sql`); the migration numbers below refer to the history before that.

## Board adapter and access

- Give the Board SDK one adapter. It decides the deployment mode once (local, managed, explicit URL, whether watchers and scheduled files work, whether the wake route answers). It also owns the actor-ID codec (build, compare, read the handle) and one paging helper.
  - `lib/board/connection.ts:3-11`, `lib/board/watch.ts:7-15`, `app/api/board/wake/route.ts:10`, `agent/extensions/board.ts:14`, `lib/mcp/events/source.ts:31` and `lib/dev-agent/dispatch.ts:100-112` each work out the mode from environment variables. `lib/board.ts:12` never passes `url`, unlike Eve. `lib/board.ts:8` describes the condition wrongly.
  - `lib/board/connection.ts:36-40`, `lib/dev-agent/authority.ts:9-11`, `lib/tasks/assignment.ts:25-26` and `agent/lib/identity.ts:36-38` each build `principal+handle`. Only the first knows the local `board:client:` form.
  - "Is this actor me?" has three answers: `actorHandle` equality (`tasks/permissions.ts:18`, `mcp/tasks/claims.ts:31`, `tasks/actions.ts:95`), the suffix match in `namesProfile` and the strict `isProfileAuthor`.
  - `lib/board.ts:15-24`, `channels/directory.ts:11-20`, `board/threads.ts:11-22` and `inbox/board.ts:63-73` hand-write paging loops.
  - `lib/board/scope.ts:12` repeats the SDK capability list.
- Let the Board watcher feed a composition point outside `lib/board`. Dev's wake-up and MCP Events subscribe there. Each filters the event types it wants once. The MCP pointer, with an explicit kind tag, belongs to MCP Events.
  - `lib/board/notifications.ts:4-8` makes the core Board client depend on Dev dispatch and the MCP queue. `dispatch.ts:6` imports `deployed()` from `watch.ts`, which closes the cycle.
  - `notifications.ts:32-33` skips Dev whenever `pointerFor` rejects an event, so narrowing the MCP schema would silently stop Dev.
  - Event types are filtered in `watch.ts:23`, `notifications.ts:16,25-28`, `events/policy.ts:83-87` and `dev-agent/dispatch.ts:77-83`.
  - `events/queue.ts:68`, `policy.ts:114-115` and `queue.ts:95-96` tell the two pointer kinds apart with `'is_root' in pointer`.
  - `lib/messages/actions.ts:14-15,54,66` wakes Dev directly while the watcher does too.
- Make one access snapshot per request. Its `canRead` includes the channel grammar. Board clients, search, inbox, tasks, schedules and briefing receive it instead of querying again. Live re-checks after an await stay explicit.
  - `CHANNEL_PATTERN.test(x) && canRead(x)` is repeated in `board/search.ts:44,65`, `inbox/board.ts:28`, `inbox/actions.ts:14`, `api/follows/route.ts:20`, `tasks/queries.ts:76`, `mcp/tools/briefing.ts:54`, `mcp/tools/inbox.ts:87`, `mcp/tools/tasks.ts:80` and `mcp/context.ts:84`. `api/schedules/route.ts:18` forgets the pattern.
  - `scopedBoard` (`scope.ts:10`) computes access, then `search.ts:42,68`, `api/schedules/route.ts:12-14`, `tasks/queries.ts:72-75`, `inbox/board.ts:27` and `briefing.ts:53` compute it again.
  - `lib/mcp/events/queue.ts:82-89` rebuilds the visibility rule as Drizzle joins, separately from `lib/channels/visibility.ts:7-20`.
- Give web routes, server actions and MCP one set of input schemas (message ID, cursor, client ID, channel) and one idempotency key. Give routes one wrapper with a single Board error-code→HTTP table and the 404-means-hidden contract.
  - The message-ID regex is in `board/threads.ts:24`, `api/threads/[id]/route.ts:10`, `tasks/planning.ts:18` and `mcp/events/policy.ts:63`, with a literal `128` in `follows`, `typing` and `mcp/tools/shared.ts:14`. Cursor caps are `512` in four places and `2048` in three. The client-ID regex is in `messages/actions.ts:41`, `tasks/work.ts:66` and `tasks/planning.ts:21`.
  - `sha256(userId\nclientId)` is in `messages/actions.ts:64` and `tasks/planning.ts:101`. MCP has `mcp/tools/shared.ts:46`.
  - `activity:20`, `search:35`, `tasks:20-21` and `threads/[id]:15` each map Board errors to HTTP. `board-response.ts:21-24` answers in English while the others answer in Italian. `lib/fetcher.ts:5` relies on 401/403/404 meaning "not available".
  - `api/search/route.ts:29-32` recomputes `partial` from search internals although `searchThreads` returns `complete`.
- Keep one active-person query, one actor-kind vocabulary (`human` everywhere, mapped to `person` only at the MCP boundary) and the external-agent identity directory outside `lib/mcp`.
  - `lib/people.ts:30-33` and `:52-57` run the same active-person query.
  - `lib/mentions.ts:1` says `person` where `lib/types.ts:4` says `human`. `channel-view.tsx:368`, `mention-menu.tsx:82`, `directory.tsx:24` and `assignee-select.tsx:50` translate.
  - `lib/mcp/directory.ts` is imported by `lib/people.ts`, `messages/queries.ts` and `tasks/{actions,queries,work}.ts`. `lib/board/actors.ts:5-14` declares its row type. `lib/board/schedules.ts` queries `mcpAgentIdentity` itself.
  - The `--` external-agent handle rule is in `mcp/identity-name.ts:24`, `accounts/handles.ts:12-16` and `board/actors.ts:42-43`.
- Move web-app policy out of `lib/board` and make seeding and actor registration one bootstrap with an explicit order.
  - `lib/board/action.ts` (session wrapper, Italian task errors), `limits.ts` (Italian copy that restates its constants) and `reactions.ts` (with a parallel emoji map in `message-item.tsx:28-35`) live in the Board adapter folder.
  - `lib/board-actors.ts:15-18` must call `ensureSeeded()` because seeding otherwise runs only on page render (`app/c/[channel]/page.tsx:33`). `seed.ts:17-20` swallows a failure, which makes `board-actors.ts:18` throw and swallow again.
  - `lib/board/action.ts:7-22` and `lib/mcp/errors.ts` translate the same Board codes.
- Remove dead and pass-through code.
  - `app/api/channels/[channel]/tasks/route.ts`, `lib/tasks/queries.ts:66-69` (`listTasks`), `lib/workspace.ts:44` (`tasksKey`), the page-less branch of `api/channels/[channel]/route.ts:4-6` with `listThreads`, `ChatThread.participants`/`lastReplyAt` (read only by a test), `author.tsx:9-11`, `inbox/model.ts:7` export, `rankMentions`, `readableRoot` and `lib/workspace-query.ts`.

## Tasks

- Give both surfaces one task command layer. It takes an actor and returns outcome codes. Web actions translate the codes to Italian and MCP to `ToolError`. It owns the claim token, the lease, the owner and claim rules, assignment preconditions, dependency validation (including self-dependency), block, answer-and-unblock, reopen, cancel, the "Dev needs the administrator" outcome and the Dev hook after every state change.
  - The claim token is in `tasks/work.ts:22-26` and `mcp/tasks/claims.ts:18-22`. The 300 s lease is in `work.ts:29,87`, `mcp/config.ts:47-50` and `mcp/tools/task-fields.ts:7-13`.
  - `permissions.ts:17-18` and `mcp/tasks/claims.ts:29-32,51-55` disagree on who may claim. The owner is coded three ways (`permissions.ts:16`, `actions.ts:95`, `mcp/tasks/access.ts:29-41`).
  - Assignment, blocking, answering and reopening are duplicated: `actions.ts:49-50`/`mcp/tools/tasks.ts:124-134`, `work.ts:49-61`/`task-claims.ts:104-123`, `work.ts:62-74`/`tasks.ts:205-215`, `actions.ts:105`/`tasks.ts:234`.
  - Dependency checks are in `planning.ts:40-47` and `mcp/tasks/access.ts:57-65`. MCP `set_task_needs` (`tasks.ts:157-161`) allows self-dependency.
  - The Dev message is written four times (`actions.ts:19-20`, `mcp/tasks/access.ts:13`, `mcp/tools/tasks.ts:236`, `mcp/tasks/claims.ts:99`). `assignToDev` (`commands.ts:14`) returns `false` for two different reasons.
  - `notifyWithoutWatcher` and `withdrawDevTask` must be remembered by every caller (`work.ts:86,90`, `actions.ts:88`, `commands.ts:28,45,61`, `task-claims.ts:68`). MCP `set_task_needs` and `unblock_task` forget.
  - `{ ...caller.member, isAdmin: false }` (`mcp/tasks/access.ts:51`, `task-creation.ts:142`) hides Dev from MCP by convention.
  - `commands.ts:61` repeats the cancellation text from `actions.ts:98`.
- Give plans and thread promotion one builder that validates keys, dependencies and assignees once and starts Dev after creation. The web composer and both MCP plan modes adapt input to it.
  - `planning.ts:68-104` and `mcp/tools/task-creation.ts:133-165` repeat plan building with different key regexes and idempotency keys. `planning.ts:106-129` and `task-creation.ts:68-78` repeat promotion. Only MCP uses compare-and-set and only the web enforces Dev authorship.
  - `task-creation.ts:107,135-136` hard-codes 15, `task-fields.ts:14` hard-codes 20.
  - `PlanStep`/`withoutStep` live in `lib/tasks/fields.ts` though only the composer uses them. The composer generates `s<n>` keys that must match the web regex.
- Derive what a viewer can do in one capability function. The web payload, MCP `availableActions` and the task details buttons read it.
  - `permissions.ts` and `mcp/tasks/view.ts:14-29` encode permissions separately.
  - `task-details.tsx:61-67,79,190,200,309` and `message-item.tsx:71,307,322-325,393` re-derive server rules, including the literal `'dev'` and the raw `assegnato` label. The chip shows the wrong assignee when the reservation and the label disagree.
- Keep one task-state table: phase, lane, needs-review, Italian name and tone.
  - `failed` is finished in `policy.ts:6-14`, held in `overview.ts:8` and open again in `task-board.tsx:61`. `queue.ts:46` has its own `DASHBOARD_STATES`.
  - `blocked || failed` is repeated in `overview.ts:21,52,82`, `queue.ts:60`, `channel-view.tsx:272` and the board filters. `channel-view.tsx:270-272` reimplements `progressOf`.
  - Italian names collide across `task-state-badge.tsx:4-12`, `overview.ts:5-10` and `task-board.tsx:35-49`. `task-board.tsx:462` keys tones separately.
- Give task labels one codec: the keys, a filter builder, one validator used by both surfaces and the assignee mirror.
  - `project`, `priority` and `due` are literals in `fields.ts:33-43`, `actions.ts:74`, `queries.ts:74`, `mcp/tools/tasks.ts:54-55`, `projects.ts:36`, `briefing.ts:39` and `queue.ts:35`.
  - Validation differs in `fields.ts:22-28`, `mcp/tools/shared.ts:25-33` and `planning.ts:30-34`. `shared.ts:31` and `writing.ts:247` hard-code "1–60".
  - `fieldLabels` omits `priority=normal`, so `mcp/tools/tasks.ts:55,87` post-filters.
  - `task-details.tsx:272` sends the raw label map as `expected` and `actions.ts:75` picks keys out of it.
- Project a task from a Board message once. The web `ChatTask`, the MCP full and compact views, plan receipts and dependency rows extend that snapshot.
  - `tasks/queries.ts:18-53`, `mcp/views.ts:27-43`, `mcp/tasks/view.ts:33-48`, `mcp/tasks/plans.ts:14-21`, `mcp/tools/reading.ts:109` and `messages/queries.ts:113-117` each call `currentTask`, `taskFields`, `taskAssignee` and `actorHandle`.
  - `mcp/views.ts:47` returns raw labels next to parsed fields, which can disagree.
- Small consolidations.
  - The "live root" check (`root.id === id && !root.deleted`) is in `actions.ts:25`, `planning.ts:44,108`, `dependencies.ts:19`, `task-creation.ts:57` and `access.ts:61`.
  - `lib/tasks/fields.ts` also holds `localDate` and `PRIORITY_NAMES`, which only the UI needs. `assignee-select.tsx` hosts `FieldInputs`, `NeedsInput` and `DueDate`.
  - `inbox/board.ts:10` and `briefing.ts:62-72` project inbox items separately. `inbox/actions.ts:14` repeats `follow`/`unfollow`.
  - `'9999-12-31'` twice in `overview.ts:44,88`, preview length 180 four times in `mcp/tasks/view.ts:40-44`, priority colours in `task-card.tsx:44-45` and `assignee-select.tsx:117`.
  - `visibleDependencies` (`dependencies.ts:27-29`), `planTasks`/`convertToTask` (`actions.ts:31-37`) and `WorkAction` are pass-throughs or unused.

## MCP

- Give MCP Events one owner for the subscription contract: one matcher for filters (the SQL prefilter is tested against it), one "subscription is current" check, one live-subscription predicate and the encryption helpers in their own file.
  - Filters are matched in `events/queue.ts:93-96`, `events/policy.ts:112-122` and `settings.ts:52-57`.
  - Authorization currency is checked in `grant.ts:23-29`, `policy.ts:49-61`, `store.ts:77-78` and `settings.ts:51`. Live subscriptions are defined in `store.ts:168-170`, `settings.ts:41-46`, `store.ts:38-44` and `dispatch.ts:20,40`.
  - `queue.ts:104`, `dispatch.ts:20` and `store.ts:24` guard states the live predicate already excludes.
  - `events/queue.ts:10` imports the store for `encryptionKey`.
- Narrow the `Caller` access API to a live check plus one shared wait loop. Mention resolution throws a tool error.
  - `context.ts:35-39` exposes `canRead`, `canReadNow`, `channel()` and `rootOf()`. `inbox.ts:87`, `writing.ts:50`, `directory.ts:53-54` and `briefing.ts:53` pick differently.
  - `tools/activity.ts:52-84` and `tools/inbox.ts:75-98` implement the same wait loop with copied timeout fields.
  - `lib/people.ts:67-70` throws a plain `Error` that becomes `internal`. `writing.ts:43-48` avoids it by resolving mentions another way.
- Keep tool-specific wording out of the shared error table and Italian view models out of `lib/mcp`.
  - `errors.ts:15-57` names tools. `errors.ts:54-55` has two keys with one message. `directory.ts:92-93` re-maps `channel_exists`.
  - `events/settings.ts:11-19,50-72` returns Italian strings and hrefs. `disconnectAgent(kind, id)` and `RevokeButton` multiplex by kind.
- Split `lib/mcp/config.ts` by reason to change and derive the scope lists from one list.
  - `lib/auth.ts` imports OAuth constants from the same module as tool limits. `MCP_MAX_ATTACHMENTS`/`MCP_MAX_ATTACHMENT_BYTES` rename Board constants. `config.ts:17,20` and `scopes.ts:4-7` list scopes separately. `agent-settings-ui.tsx:14-15` hard-codes the server name.
- Share small formats.
  - Thread URLs are built in `mcp/tools/reading.ts:102`, `mcp/tasks/view.ts:37`, `events/settings.ts:58` and `message-item.tsx:38-39`.
  - File-name rules in `mcp/attachments.ts:17-22,57` repeat `lib/board/limits.ts`. MB formatting differs in `attachments.ts:9` and `reading.ts:130`.
  - The `as` field is a string in `define.ts:8-13` and validated by hand in `context.ts:51-52`. `prompts.ts:7` puts the regex in the schema.
  - `search.ts:24` and `api/search/route.ts:16-17` repeat search validation. `reading.ts:54` and `search.ts:75` accept 2 characters while describing 3.
  - `"<name> via @<person>"` is formatted in `directory.ts:33`, `settings/agents/page.tsx:135` and `lib/mentions.ts:80`. `'Applicazione senza nome'` appears three times.

## Dev

- Make Dev one feature with an app face (authorize, withdraw, wake) and an agent face. Give each table one owner and mark what Eve may import.
  - `lib/dev-agent/claim-store.ts` and most of `records.ts` are used only by `agent/`. `records.ts:197` deletes claim rows that `claim-store.ts:50` owns. The current-attempt predicate is at `records.ts:55,231,244` and `claim-store.ts:20`.
  - Eve imports `lib/dev-agent/*`, `lib/channels/visibility.ts`, `lib/board/connection.ts` and `lib/agents.ts` by relative path and they must avoid `server-only` and `@/`. Nothing marks them.
  - `authority.ts:6-21` holds transport, a web reaction, identity, mention parsing and task policy. `publications.ts:4-50` mixes the git file model with storage.
  - `agent/lib/facts.ts` is both the Board client factory and the admin cache. `agent/lib/identity.ts` mixes session auth, authorship, task policy and publish policy. `agent/hooks/admin-only.ts` also renews leases and settles tasks.
- Put the timing values that must agree in one module.
  - `claims.ts:11` (300 s), `records.ts:28-30` (1 day, 7 days, 10 min), `thinking.ts:7` (20 min), `recover-dispatches.ts:6` (15 min) and `facts.ts:8` (5 s).
- Generate repository facts in the prompt from `lib/dev-agent/repository.ts` and the publish policy, and say each guideline once.
  - `agent/instructions.md:3,21,32` and `agent/skills/bacheca-repo/SKILL.md:2,5,36-37` restate the repository, branch prefix, connector and forbidden paths. Commit `b91f050` had to change them together.
  - Task-closing rules are in `instructions.md:25`, `work.ts:71-73` and `task_*.ts`. The untrusted-text rule is in `instructions.md:15`, `work.ts:75` and `board__read.ts:10`.
- Check the administrator in one place per call plus one channel check, and use the same admin rule as the web app.
  - `agent.ts:13-18`, `admin-only.ts:21`, `tool-guard.ts:7-15` and `publish_pull_request.ts:27-31` all check. The message is copied three times.
  - `agent/lib/facts.ts:35-40` re-encodes `lib/admin.ts` and the suspension rule in SQL.
- Remove what Eve does not read.
  - `agent/extensions/board.ts:17-18` (`authorize`, `authorizeClaim`) configure disabled tools. `dev_agent_claim.dispatchId`, `Publication.createdAt` and the per-claim `leaseSeconds` are never read.
  - `startDevTask(…, reason)` and `notifyDevMessage(member)` take flags their callers already resolved. `claimTask(…, source)` switches on the argument's shape.

## Accounts

- Keep one account-status definition (active, onboarded, administrator) as a SQL fragment plus a predicate. The session, MCP, people directory, sign-in and Dev use it.
  - Suspension is defined in `lib/session.ts:13`, `accounts/membership.ts:9`, `mcp/member.ts:25-26`, `agent/lib/facts.ts:36-38` and `app/sign-in/actions.ts:36`. Only some honor `banExpires`, and no ban ever sets it.
  - Onboarded means complete names in `membership.ts:29` and `onboardedAt` in `people.ts:32,56`.
  - The administrator is the `ADMIN_EMAIL` account in `lib/admin.ts`, re-encoded in `facts.ts:37`. Better Auth's `role` column, set at sign-up (`auth.ts:97`), authorizes `banUser`/`unbanUser` in `app/admin/actions.ts:55-59`. `lib/admin.ts:3` falls back to a personal address.
  - `isMember`/`getSessionMember` (`session.ts:17-24`) are a thin layer. Three admin gates differ (`admin/page.tsx:11-13`, `requireAdminUser`, `admin/actions.ts:20-21`).
- Give account routes, links, notices and durations one module that both code and copy read.
  - `'/sign-in'`, `'/onboarding'` and `'/consent'` are literals in six files while `MCP_LOGIN_PAGE`/`MCP_CONSENT_PAGE` go unused.
  - `/sign-up?invite=` is built in `invites.ts:98` and read in `sign-up/page.tsx:18`. `/admin/invites` is a redirect that exists only because `invites.ts:148` still links to it.
  - The one-hour verification and admin-access links and the invite-request window restate their durations in copy (`sign-in/actions.ts:41`, `email.ts:49`, `auth-form.tsx:149,225`, `invites.ts:12,134`, `request-invite-form.tsx:67`).
  - `INVITE_REQUIRED` (`auth.ts:23`, `auth-form.tsx:166,200`) and `verify-failed`/`suspended` notices (`onboarding/page.tsx:22`, `sign-in/page.tsx:13-16`) are unshared. Nothing produces `suspended`.
- Return domain outcomes from invites and member access. Translate them in the actions.
  - `lib/invites.ts` and `accounts/member-access.ts` return `AccountResult` with Italian copy. `member-access.ts:3-5,29` owns button labels.
  - `accounts/forms.ts` changes for five reasons. `lib/admin.ts` and `lib/auth.ts` import it.
  - `inviteMember(source)` (`invites.ts:164-197`) serves three workflows and approves a request inside a lookup.
- Keep the invite gate in the invite module and split onboarding from profile edits.
  - The three Better Auth hooks in `auth.ts:93-120` and the claim functions in `invites.ts` share a call order.
  - `saveProfile(mode)` (`profile/actions.ts:33-75`) switches authorization, `onboardedAt`, Board registration and navigation. A failed `ensureBoardActor` after commit (`:69`) leaves a member with no Board actor.
  - Names are joined in `auth-form.tsx:192`, split in `profile/data.ts:15` and joined again in `profile/actions.ts:65`. Reserved handles are checked in `accounts/handles.ts:21-24` and `profile/actions.ts:12-17`.
- Put shared account UI in `components/account` and pass server actions in from pages.
  - `components/onboarding/{form-ui,use-form-action,account-menu}` are used by consent, admin, profile and the sidebar. `components/{admin,onboarding,auth-form}` import `app/*/actions`. `onboarding/page.tsx:6` imports `app/profile/data`.
  - "Is this production?" is decided four ways (`email.ts:19`, `app-url.ts:10`, `layout.tsx:26`, `auth.ts:151`). Three date formatters share `it-IT`/`Europe/Rome`.

## Workspace UI

- Give each API route one path builder and one response type that its producer is declared to return. Refresh groups use the same builders.
  - `lib/workspace.ts:17-34` declares `ThreadPage`, `TasksPage` and `SearchPage` apart from their producers. `Schedule` (`inbox.tsx:246-254`), the activity response (`workspace-data.tsx:207`) and follows (`channel-view.tsx:45`, `thread-panel.tsx:49-50`) are typed inline. `/api/follows` returns two shapes.
  - `workspace-data.tsx:178-181` repeats route prefixes as literals. `/api/follows` and `/api/schedules` have no builder.
  - `projectPath` (`lib/workspace.ts:39`) and `copyThreadLink` (`message-item.tsx:37-46`) hard-code query keys owned by `navigation.tsx`.
- Ship facts and permissions in the payload: the task assignee, project and edit permission on messages, and archivability on channels.
  - `message-item.tsx:71,307,322-325` reads raw labels and `'dev'`. `archive-channel-button.tsx:14` repeats the home-channel rule from `lib/channels/actions.ts:82`.
- Let each mutation own its invalidation and keep one freshness mechanism besides explicit refresh.
  - Callers choose a refresh group by hand (`message-item.tsx:78,87,384`, `composer.tsx:128,134`, `thread-panel.tsx:86`, `channel-view.tsx:62`, `inbox.tsx:122,348`, `channel-members.tsx:87,108`). `useActivity` refreshes everything and a 60 s `refreshInterval` runs too.
  - Follow toggles (`channel-view.tsx:58-65`, `thread-panel.tsx:80-89`) and "save to inbox" (`message-item.tsx:74-81`, `thread-panel.tsx:135`) are duplicated.
- Split the `Navigation` context into route state, overlays and the environment, so generic UI does not depend on workspace navigation.
  - `navigation.tsx:56-70` and `workspace-shell.tsx:65-78` mix URL state, session, clock, media flags, live state and openers. `ui.tsx:10,128-135` imports it.
  - Views map to panes in `workspace-shell.tsx:88-96`, `channel-view.tsx:139`, `sidebar.tsx:27` and `task-board.tsx:83-84,113`.
  - `TaskSeed` is declared twice (`navigation.tsx:67`, `task-composer.tsx:21-25`). The `directory` name collides.
- Give each message and composer mode its own component around shared parts. Extract shared UI pieces.
  - `MessageItem` takes `summary`, `typing`, `highlight` and `match` for one caller each and hosts task dialogs. `Composer` branches on `address` and `re`.
  - Stick-to-bottom scrolling (`channel-view.tsx:159-193`, `thread-panel.tsx:36-75`), copy-and-toast, `plural`, and the confirm dialog (`archive-channel-button.tsx:31-57`, `channel-members.tsx:57-95`, `inbox.tsx:327-358`) are copied. `thread-panel.tsx:13,15` imports `channel-view` and `message-item` for small helpers.
  - Dates must pass `!!today` (`format.ts:8-36`). `inbox.tsx:171-172,186`, `search.tsx:161` and `format.ts:35` forget. `thread-panel.tsx:203` reimplements day breaks.
- Derive shown values from their constants and keep one actor kind label and colour.
  - `composer.tsx:161,256` restate file limits. Repetition is `'1d'|'7d'` in the composer and milliseconds in `inbox.tsx:287`. The typing throttle, abort and lease are in three files.
  - `message-item.tsx:120-128`, `mention-menu.tsx:90-94` and `author.tsx:54` label and colour agents differently. `author.tsx:32` tests `'dev'`.
  - Dead CSS: `.prose-chat` headings (`globals.css:122`), `--sidebar-ring`. Unused props: `useChannelExit(warning)`, `Options.className`, `AuthorAvatar size 'lg'`.

## Kept on purpose

- `agent/tools/board__*.ts`: Eve needs one override file per slot of the mounted `@eve/board` extension, and Dev needs its channel.
- The remote-`BOARD_URL`-on-Vercel path (`notifyWithoutWatcher`): a real deployment mode without native watchers. It becomes one Dev hook instead of call sites.
- Better Auth's `disabledPaths` stays a deny-list: an allow-list needs the same knowledge of the library's routes.
- The dummy password hash in sign-in, the `Retry-After` shim, the typing timeouts and the Board-specific workarounds that comments explain.
- `invite.invitedBy IS NULL` for administrator invitations: users are suspended, never deleted, so the `set null` case does not occur.

## Comments and tests

- Remove comments that restate code, fix stale ones (`lib/board.ts:8`, `agent/lib/network.ts:2`, `app/admin/invites/page.tsx:4`), keep those about providers, races and security.
- Review tests last: remove tests that restate the implementation or cannot fail, and rewrite those tied to internals.

## Verification

- Nine find, verify and fix rounds ran over special cases, hidden links, needless links, surplus code and regressions against HEAD. Each finding was checked by an agent trying to refute it. The last round confirmed nothing worth fixing.
- Fixes from those rounds:
  - `drizzle/0004` drops the `dev_agent_claim` columns that nothing reads (`leaseSeconds`, `dispatchId`, `threadId`). Board's lease cap is a single constant (`lib/tasks/limits.ts`).
  - A task's `reopen` capability now includes the check on handing the task to Dev, so the web UI and MCP no longer show a reopen that the command would refuse.
  - Authorship of reactions and messages is decided by the full actor ID, not the handle.
  - When an admin schedules a reply in a thread Dev is working on, it is refused with an explanation (`startsDev`).
  - `/api/workspace` and the channel page share one builder (`workspaceData`).
  - When onboarding fails on Board, the profile is not saved.
- Final checks:
  - `tsc` is clean, including with `--noUnusedLocals` and `--noUnusedParameters`.
  - `pnpm test`: 154 of 154 pass. `pnpm test:web`: 1 of 1 passes.
  - MCP `initialize`, `tools/list` and `prompts/list` are JSON-equal to HEAD.
  - Every remaining import cycle goes through the lazy `lib/board/watch.ts` → `lib/board-events.ts` edge.

## No legacy, strict comments

The product is not in production, so nothing old is kept.

- Remove the Better Auth `admin()` plugin: suspension is `user.suspendedAt`, written by `setSuspended` and enforced by one session-create hook. The administrator is only `ADMIN_EMAIL` (now required).
- Squash the migrations into `drizzle/0000_baseline.sql`; existing databases are reset.
- One task path: native reservations, with the `assegnato` label only for routing on the in-process Board. Label-only assignments, the second queue cursor and the person-label claim rule are gone. The claim token context changed.
- Profiles are created complete at onboarding (`onboardedAt` gone). The library verifies the signed OAuth query; the local copy is gone.
- Rate limits run on Vercel Firewall rules instead of a per-instance map.
- No comments in code. `pnpm lint` (and so `pnpm build`) fails on any comment, inline disables included. What the last comments said is now a name (`sameAsMissing`, `GIT_IGNORING_SANDBOX_REPO_CONFIG`, `connectOnlyToTheAddressesApproved`, `recordActorWithoutPosting`, `thisDeploymentOriginNotHostHeader`, `takeAsLongAsAPasswordCheck`, the hook file `cancel-turns-not-from-administrator.ts`, the trigger function `end_refresh_tokens_of_changed_consent`) or a test: Board extension tools all overridden, BoardError from another SDK copy, a withdrawn claim not recreated, a private channel's owner not deletable, attachments only as bytes, refresh tokens deleted not revoked, and what Eve can import.

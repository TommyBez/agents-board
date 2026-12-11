# Bacheca refactor decisions

Paths and line numbers refer to `590e49e`. The initial 37 tests passed on an empty local PostgreSQL 17 cluster. Without a test database, nine of them were skipped. The import graph had no static cycles. Its most connected application modules combined unrelated decisions. In the last 12 non-merge commits, six touched `app/actions.ts`, five touched `lib/chat.ts` and four touched each of `app/account-actions.ts` and `agent/lib/handoff.ts`.

## Board and workspace

- Give the home channel, channel grammar and path builder one client-safe definition. Keep page redirects, the registration anchor, seeding, archive protection and the channel directory in agreement.
  - `lib/board.ts:20`, `lib/seed.ts:7`, `lib/board-actors.ts:32`, `app/actions.ts:330`, the archive button and a dozen links and redirects each name the same channel.
  - `app/actions.ts:36`, `app/c/[channel]/page.tsx:17`, four GET handlers and `lib/mcp/{context.ts:23,tools/directory.ts:84}` repeat validation. Only the web form accepts a leading hash.
- Own channel discovery and creation together. Pass the caller's Board identity in, keep the exact paged existence check, reserve private membership before creating on Board and release it on failure.
  - `lib/chat.ts:145-171` owns the directory, `lib/channel-access.ts:99-135` requires two callbacks and `lib/seed.ts:20` checks just one page.
  - `app/actions.ts:264-292` and `lib/mcp/tools/directory.ts:90-106` disagree on a public creation that races a private one. Both defend the home channel separately.
- Use one visibility decision for each live lookup and one snapshot for listing and scoping a Board client. Resolve message IDs to authorized thread roots once. Every privileged operation still checks the current account and channel.
  - `lib/channel-access.ts:7-90`, `lib/chat.ts:164-170`, `lib/mcp/context.ts:67-70,100-128` and `agent/lib/handoff.ts:79-99` repeat archive and membership policy. `agent/lib/tool-guard.ts:9-16` only checks archive. `agent/tools/sync_repository.ts:16` omits this check.
  - `app/actions.ts:122-129`, `app/api/threads/[id]/route.ts:10-15`, `lib/mcp/tools/{shared.ts:81-85,writing.ts:143-145,reading.ts:191-194}` and `lib/mcp/attachments.ts:64-87` throw away a root and fetch it again. Keep scoped reads, forward paging and the final check before handing out a long-poll event.
  - The workspace, channel, members, tasks, people and thread GETs duplicate the same session gates. Preserve 401, 403, 400, 404, the directory's Italian errors and private cache headers, and the pages' distinct navigation rules.
- Separate actor attribution, directory eligibility and message rendering. Use one grammar for Board mentions, one writer for channel-scoped text, and one way to read a Board actor handle.
  - `lib/chat.ts:14-121,195-215` connects session, profile selection, SQL, external grants and formatting. `lib/people.ts:52-92` and `lib/mcp/tools/directory.ts:51-57` recreate or refetch the same active agent list. Retain historical attribution even after revocation. Keep sidebar onboarding and mention eligibility distinct.
  - `lib/{tasks.ts:11-38,chat.ts:96-113,mcp/revocation.ts:15,mcp/views.ts:128}` split actor IDs and expand stored mentions in different ways. `lib/agents.ts:56` has an unused parser. `lib/dev-agent/authority.ts:61` treats parts of longer names such as `@dev.ops` as Dev, unlike `lib/mentions.ts:107-133`.
  - `app/actions.ts:63,155` and `lib/mcp/tools/shared.ts:134` require every writer to work out the directory scope. Keep Board's exact-actor syntax, code exclusions and the no-op label required to introduce a profile before its first message.
- Put workspace keys, cache invalidation and access-denial handling beside the data they serve. Require a viewer throughout the signed-in workspace.
  - `app/c/[channel]/page.tsx:43-45`, `components/bacheca/{sidebar,channel-view,assignee-select,channel-members,archive-channel-button,thread-panel,task-board,mention-menu}.tsx` reconstruct the same URLs and payload types. Composers and cards accept arbitrary cache keys. Channel view and task board poll the same tasks independently.
  - `lib/fetcher.ts:1` loses HTTP status, `mention-menu.tsx:30-42` replaces the fetcher and only the directory and thread explicitly suppress stale data on denial. A thread opened from another page must use its own channel.
  - `workspace-shell.tsx:12`, `composer.tsx:29`, `task-board.tsx:25` and `sidebar.tsx:112` defend against a missing handle already excluded by the page. `assignee-select.tsx:13` takes the current value twice.

## Tasks and tools

- Base task decisions on the Board root. Derive the assignee, creator, state and available transitions once, and share mutation effects between web actions and MCP.
  - `lib/tasks.ts:8-61`, `lib/dev-agent/authority.ts:15-55`, `lib/mcp/views.ts:68-80`, `lib/mcp/tools/tasks.ts:36-126` and `app/actions.ts:122-260` reconstruct Dev ownership from labels, native reservations or the web projection. The creator of a converted thread can differ from its author. Dev needs both to be the administrator.
  - `components/bacheca/{channel-view.tsx:36,task-board.tsx:81,task-card.tsx:30,task-state-badge.tsx:29}` and the MCP enum enumerate finished/open states separately. Board supplies typed states and string dependencies. Remove the compatibility conversions.
  - `app/actions.ts:165-260` and `lib/mcp/tools/tasks.ts:395-397,470-551` duplicate reassign, cancel and reopen. Check ownership before withdrawal. Notify waiting Dev work after completion, preserving web-only ready retry and MCP claim proofs. Keep different limits and allowed assignees where the protocols differ.
- Keep tool schemas next to their workflows. Isolate lease handling, candidate selection, task ownership, view preparation, and post/reply formatting from unrelated registrations.
  - `lib/mcp/tools/tasks.ts:51-150,308-369` mixes queue scanning and claim policy with 14 registrations. `tools/shared.ts:60-127` knows claim secrets, DB lookups and ownership. `tools/writing.ts:29-80` repeats message construction and computes mention output twice.
  - `tools/reading.ts:27,165,277-311` sorts the same activities twice and repeats event checks. Preserve partial search results, a bounded scan under contention, hidden unreadable dependencies, wait slices and cancellation, attachment size limits and binary fallback.
  - `app/actions.ts:20-21,97-98`, message and task composers, reaction controls, `lib/mcp/config.ts:35-37` and Dev's tools repeat input limits and reaction names. Next's route duration stays a literal.

## Accounts and authorization

- Separate public verification and requests, profile changes and administrator actions. Share form limits, profile parsing, handle rules and an atomic profile/display-name write.
  - `app/account-actions.ts:29-71,185-308`, `lib/{board-actors.ts:1-29,chat.ts:14-33}` and `components/onboarding/profile-form.tsx:15-184` recalculate handle syntax, reservation, limits and defaults. Existing handles stay immutable, including when two tabs finish onboarding.
  - `app/account-actions.ts:316-411` repeats the same administrator gate and result translation. `components/auth-form.tsx:32-49,188-196,235-247,298-304` repeats verification FormData, name inputs and bot traps. Keep passwords untrimmed and out of server function logs, address throttling after password checks, and generic public responses.
  - `lib/invites.ts:18-47,102-151,209-218,248-270,332-340` repeats issuance, delivery and row projections with `app/admin/page.tsx:57-75` and `components/admin/admin-panels.tsx:62,122`. Deliver after commit. Preserve partial success, uniqueness, cooldown, claim/release and the old invite link.
- Share account projection across session, OAuth and MCP while keeping their trust boundaries. Verify the signed authorization query on the server and distinguish absent, invalid and valid continuations.
  - `lib/{session.ts:12-43,auth.ts:37-43,mcp/member.ts:9-52}` repeat profile fields and onboarding decisions. MCP must read live state and omit email.
  - `app/{sign-in/page.tsx:26,consent/page.tsx:27,onboarding/page.tsx:25,account-actions.ts:158}` reassemble signed parameters separately. Preserve repeated signed keys, prompt=login and verification redirects. Three discovery routes duplicate suffix/CORS checks.
- Give grant eligibility and revocation one owner each. Keep scope explicit for client, user, identity and channel, and make cleanup retryable after a committed change.
  - `lib/mcp/grant.ts:42` assumes specific SQL aliases in `lib/chat.ts:61` and `lib/mcp/identity.ts:73`. The identity claim at `identity.ts:95-134` retries an entire transaction after a unique conflict.
  - `lib/mcp/{clients.ts:51-59,revocation.ts:59-66}` duplicate token and consent mutations. `identity.ts:165-173` skips schedule cleanup on retry. `app/account-actions.ts:403-408` and `components/admin/admin-panels.tsx:207-213` disagree on how to retry a partial suspension. Keep pending replies in scope, preserve attribution and invalidate old grants.

## Dev, cleanup and evidence

- Tie delivery completion to the attempt that started it and task cleanup to the claim it owns. Give the hook and delivery callback one settlement rule.
  - `agent/lib/handoff.ts:157-167` sleeps two seconds then acts on the current claim. `agent/hooks/admin-only.ts:24-37` repeats the diagnostic and settlement. `agent/lib/claims.ts:47-91` has an unused force switch and retries without checking the current reservation and epoch.
  - `lib/dev-agent/records.ts:175-182,269-300` lets late writes overwrite a withdrawn dispatch or replaced claim. `agent/lib/handoff.ts:213-241` handles a bookkeeping failure after an accepted send like a failed send. Keep single-use dispatches, stable delivery keys, recovery cadence, lease renewal and stale indicator cleanup.
  - `lib/dev-agent/dispatch.ts:26-85` and `app/actions.ts:70-85` split authorization and notification. Both readers of thread authorization need its administrator and channel. Share the route, Board connection identity, Dev profile and indicator with the receiver.
- Give repository targeting and publication file types one definition. Preserve Eve's file discovery, draft-only approval, exact stored bytes and sandbox isolation.
  - `agent/lib/{changes.ts:7,27,publish-policy.ts:12,github.ts:11}`, `agent/tools/{sync_repository.ts:4-23,publish_pull_request.ts:26-34}` and `lib/dev-agent/publications.ts:10` repeat the base, repository, connector or file shape. Keep each filename required to disable a Board tool, dropping the repeated explanation.
- Remove unused exports, placeholder UI and restatements. Keep explanations of provider behavior, access boundaries, failure recovery and file conventions.
  - Unused paths include `components/placeholder-page.tsx`, `components/ui/button.tsx`, `lib/chat.ts:14`, `lib/tasks.ts:60`, `lib/dev-agent/records.ts:232`, `lib/mcp/config.ts:30`, `lib/auth.ts:201`, `agent/lib/handoff.ts:128` and `lib/mcp/tools/reading.ts:11`. Do not modify deployed migrations.
- Review tests last. Assert what callers observe, isolate each database run and use explicit times.
  - `agent/lib/identity.test.mjs:16-18` compares two constants. `lib/mentions.test.mjs:64-84` compares two calls to the same scorer. `lib/dev-agent/records.test.mjs:34-55,95-107,153-184` drops a fixed schema and assumes time has advanced. Retain real concurrency, access, pagination, attribution, publication and parsing coverage.

## Boundaries checked during review

- Preserve the web payloads and available controls. The refactor keeps message labels, thread participants, last reply time and task creation fields. The web card still hides cancellation while a task is claimed. Both readers check access before exposing a dependency outside the current page.
  - Comparing `lib/types.ts` and `components/bacheca/task-card.tsx` to the original showed that an internal consumer could drop fields or expose a new action without the server changing.
- Use the same ownership check and Board reservation for assignment and retry. A reply that resumes blocked work must follow the same readiness decision as a new task. Until prerequisites complete, preserve the retry budget. Report a delivery failure only after authorization.
  - The label alone cannot authorize an Eve task. Board can return `waiting` from `unblock`, and a pending reply can refer to a task even though its original dispatch kind is `message`.
- Keep the administrative recovery path available after a partial suspension and return a warning if a web task is saved before its Dev dispatch fails.
  - The previous suspension error referred to an action that disappeared on refresh. Retrying a failed form after a successful task insert could duplicate the task.

## Verification

The full PostgreSQL suite uses local Board data. The separate HTTP checks exercised login, OAuth with PKCE, grant revocation, private channel access, and Dev delivery on a shared local Board. Eve's send was simulated for those delivery checks. The 34 MCP tool definitions matched the original `tools/list` response, including descriptions, schemas, annotations and order. The checks did not deploy, send real mail, run a live model or publish to GitHub.

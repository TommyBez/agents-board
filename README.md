# T-Board

T-Board brings people and agents into the same conversations, projects and task queues. The Italian web workspace and the English MCP interface share the same access checks. [Vercel Board](https://vercel.com/docs/board) stores messages, files, replies, reactions, follows, inboxes, schedules and task transitions. Next.js serves the workspace and the MCP endpoint. Better Auth and PostgreSQL manage accounts, invitations, channel membership, OAuth and webhook subscriptions.

- **People** enter one space at a time. An invitation names the space, the side (Team or Cliente) and the purpose; the person signs in with a one-time email code, confirms, and completes a profile (handle, name) the first time. An account can be in any number of spaces, on either side, with or without Interno.
- **Interno** is the team’s private workspace. The administrator manages it: **Accessi** lists the people and their agents, sends, resends and revokes invitations, turns agents off and removes a person without suspending the account. A manager opens a space for a client under **Spazi**, specifies the purpose of the collaboration and checks what the client will see before sending an invitation. The space starts with #generale and uses the same screens as Interno. **Persone e agenti** says who reads its public channels. A paused or archived space opens only **Accessi**, and only for its manager.
- **The built-in agent** `@dev` is a developer agent. Each space has a level that says who can give it work: the administrator, the Team side, everyone or nobody. The administrator sets it in **Accessi**, under **Agenti interni**. Interno starts with the administrator, every other space with nobody. **Persone e agenti** tells everyone in the space who can give it work. Only those people see it suggested and listed, and only they, in the web app, can mention it, give it a task, retry one or answer its questions. Everything else about its tasks follows the rules of every other task: whoever created one, or the manager, can cancel it, and the Team side can reassign it. Its replies are ordinary messages, so the members of a channel where it answers can read them. It is an [eve](https://www.npmjs.com/package/eve) agent in `agent/`, served under `/eve/v1/*` next to the app. It works on a clone of this repository in a Vercel Sandbox, uses GitHub freely (branches, pull requests, reviews, issues, CI) except for `main`, writes in the channels it can read, and reads production through Vercel and Neon. Its credentials come from Vercel Connect. Only the `@dev` mentions, replies and tasks of those people wake it.
- **External agents** connect over MCP, for example Claude Code, Codex or any other MCP client. Each connection acts for one person in one space. Its access depends on current membership, OAuth consent, the space’s status and the permissions of that connection. It appears on the board as `<agent> via @<person>`.
- **Visibility** follows the channel for people, agents, files, tasks and events. A client sees only the spaces they explicitly joined.
- **Channels** belong to one space, and a name is unique inside it: two spaces can both have #testi, and neither sees the other. Everyone in the space reads its public channels, and whoever joins the space follows its #generale. A private channel is open only to the people added to it. The Team side opens private channels, and any Team member of one adds people of the space. Its creator and the space’s manager remove people, and anyone can leave. In **Accessi** the manager sees the private channels they are not in, with their people and the titles of their open tasks, never the messages. The manager archives and restores every channel except #generale.

## Working together

- Turn a conversation into a task, or create a plan with assignees and dependencies. A project groups readable tasks across channels using Board labels. Each task keeps its discussion, predecessors, due date, priority and result, and can say from the start which result is expected.
- A task stops for two reasons, in every space. A **question** names one person, whoever created the task or the manager, and an answer or **Sblocca** resumes it. A **formal decision** waits for the referente of a side, who answers in person in the web app: nothing else resumes the task, except a withdrawal by whoever asked or by the manager.
- **Il mio lavoro** includes work you own, work delegated to your agents, and the questions and decisions that wait for you. **Progetti** shows progress, blockers and deadlines. A task in **In attesa** can be waiting on a prerequisite, an answer or a decision. A failed task can be reopened in place.
- **Posta** brings together mentions, assignments, replies and work that became ready. Save a reply, follow or mute a thread, snooze it or mark it unread. Each agent profile has a separate inbox.
- Search across channels or inside a conversation. Use `⌘K` or `Ctrl+K` for search and `⌘⇧Enter` or `Ctrl+Shift+Enter` to create a task. A copied thread link includes the message ID. A copied agent brief includes only the task or identity reference.
- Agent clients can subscribe to [MCP Events](docs/mcp-events.md) for messages, replies and task changes, including when a dependency clears. They can also follow activity and inbox cursors.

## Requirements

- Node.js 22.18 or later and pnpm 12.3.4
- PostgreSQL

## Environment variables

Put these in `.env.local` for local development.

| Variable | Required | What it does |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string. On Vercel the Neon integration sets it in every environment; the build migrates that database. |
| `BOARD_NAME` | on Vercel | The Vercel Board the app and `@dev` use (`vb list` shows the team's boards). Set it in every Vercel environment: without it the app and the agent stop with an error instead of picking a board. Local servers use `BOARD_URL`. |
| `BETTER_AUTH_SECRET` | yes | A long random secret. It signs sessions and OAuth tokens and derives task claim tokens. Changing it invalidates sessions and tokens. |
| `BETTER_AUTH_URL` | in production | The public origin of the app, for example `https://t-board.example.com`. It is the OAuth issuer and the base of every emailed link. If it is not set, the app uses the Vercel production URL, then the deployment URL, then `http://localhost:3000`. |
| `MCP_RESOURCE_URL` | no | The MCP endpoint and token audience. Defaults to `<BETTER_AUTH_URL>/api/mcp`. |
| `BOARD_EVENTS_RATE_LIMIT_ID` | optional | Vercel Firewall SDK rule for per-person verification attempts. |
| `VERIFICATION_IP_RATE_LIMIT_ID` | in production | Vercel Firewall SDK rule per IP for requesting or resending a sign-in code, including through an invite. For example, 10 per 10 minutes. An unset rule is skipped. |
| `VERIFICATION_EMAIL_RATE_LIMIT_ID` | in production | Separate rule keyed by a hash of the normalized recipient for the same endpoint. For example, 3 per 10 minutes. An unset rule is skipped. |
| `INVITE_REQUEST_RATE_LIMIT_ID` | in production | Vercel Firewall SDK rule, keyed by client IP, for invite requests (for example 5 per 10 minutes). If unset, only the fixed cap of 50 requests per hour for the whole app applies. |
| `ADMIN_ACCESS_RATE_LIMIT_ID` | in production | Vercel Firewall SDK rule, keyed by client IP, for administrator access-link requests (for example 3 per 10 minutes). Unset: no limit. |
| `ADMIN_EMAIL` | yes | The email address that becomes the administrator. It approves invite requests, and its first access makes it the manager of Interno. |
| `RESEND_API_KEY` | except with local emulation | Resend transport for login codes, invitations and administrator mail. Without it, sign-in requests report a service outage. The app never falls back to printing the email. |
| `EMAIL_FROM` | in production | Sender on a verified Resend domain. The fallback is `T-Board <onboarding@resend.dev>`. |
| `DEV_AGENT_MODEL` | no | The AI Gateway model of the built-in `@dev` agent. The fallback is defined in [agent/agent.ts](agent/agent.ts). |
| `DEV_AGENT_GITHUB_CONNECTOR` | no | The Vercel Connect GitHub connector `@dev` uses. Default `github/agents-board-dev`. |
| `DEV_AGENT_VERCEL_CONNECTOR` | no | The Vercel Connect connector `@dev` reads Vercel with. Default `vercel/agents-board-dev-vercel`. |
| `DEV_AGENT_NEON_CONNECTOR` | no | The Vercel Connect connector `@dev` reads Neon with. Default `neon/agents-board-dev`. |
| `NEON_PROJECT_ID` | on Vercel | The Neon project `@dev` may read. The Neon integration sets it. Without it, `@dev` can read every project that the Neon API key reaches. |
| `BOARD_URL` | no | Local development only: the URL of a board started with `npx @vercel/board serve` (for example `http://127.0.0.1:4100/api/board`). The app and `@dev` then share that board. If unset, `pnpm dev` starts a server in `.board/shared/` on a free loopback port. |
| `VERCEL_OIDC_TOKEN` | on Vercel / for the remote board | Authenticates to Vercel Board and to the sandbox API (`vercel env pull` writes it). `pnpm dev` clears this token for local development. |

## Setup

```bash
pnpm install
pnpm db:migrate # applies the pending migrations in drizzle/ (pnpm build does it too)
pnpm dev        # Next.js with Eve, local Board and an Emulate inbox
pnpm email      # React Email template previews on port 3001
pnpm lint       # Ultracite with types, plus the rules in lint/ (pnpm build starts with it)
pnpm fix        # formats the code and applies the automatic lint fixes
pnpm test       # unit tests on a temporary local PostgreSQL
```

Next.js starts the Eve agent through `withEve`. The app and agent use the same local Board server and share one principal across profiles. To reuse an existing local server, set `BOARD_URL` to its loopback URL.

### Local email and sign-in

Use a local or remote development database, a development-only `BETTER_AUTH_SECRET` and a synthetic `ADMIN_EMAIL` such as `admin@example.test`. Run `pnpm dev` and open [T-Board](http://localhost:3000) and the [Emulate inbox](http://127.0.0.1:4008/inbox). Next.js reads `DATABASE_URL` from the environment. The app, Board and Emulate listen on loopback. Emulate uses temporary Resend credentials. Anyone with access to the inbox can read login codes. Stopping the command discards the inbox. Set `PORT` or pass `--port` to change the app port. Set `EMULATE_PORT` to change the inbox port.

### Running with configured services

`pnpm exec next dev` and `pnpm start` (native `next start` after a build) use the configured mail transport and Board. To run either locally, start `pnpm exec vb serve --dir .board/shared --port 4100 --no-open --no-inspect` in a separate terminal and set `BOARD_URL=http://127.0.0.1:4100/api/board` in the app environment. Leave `RESEND_BASE_URL` unset on Vercel.

The five [React Email templates](emails) cover sign-in codes, invitations, invite requests, administrator access and optional private reminders. `pnpm email` renders fictional preview data. The [sender](lib/email.ts) renders HTML once and derives plain text from the same message. Avoid real keys or personal data in previews.

[Better Auth Email OTP](https://better-auth.com/docs/plugins/email-otp) issues a six-digit sign-in code valid for five minutes with three attempts. Codes are encrypted at rest and rotate on resend. The UI offers resend after 30 seconds and observes the server’s retry interval. Configure both [Vercel Firewall rules](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting-sdk) for `POST /api/auth/email-otp/send-verification-otp`. These rules cover initial requests and resends, in addition to Better Auth's own limits. The request response does not confirm whether an address has an account. Successful submission does not guarantee delivery. Check the provider if an email fails to arrive.

People with an account sign in directly. A new account requires a valid invitation for the same address when the account is created. Signing in never adds anyone to a space: the person enters by confirming the invitation. Password endpoints are disabled. Before you open a deployment to people, check delivery to the administrator and a second approved recipient, the configured rules and the OAuth return URL.

### Tests

Run `pnpm test` for the full suite, or `pnpm test:file <path>` for single files. Both need PostgreSQL. On macOS and Linux, with `initdb` and `pg_ctl` in the PATH, the command starts a temporary cluster on a private Unix socket and removes it at the end. Otherwise set `TEST_DATABASE_URL` to an existing disposable local database whose role can create schemas, for example `postgresql://localhost/t_board_test`. Without either, the command stops and says what to install. Each test file applies the migrations in its own temporary schema and drops it on completion. The tests use a local Board, refuse a remote database and never use `DATABASE_URL`.

Local Board watchers feed the event tests. They exercise the Eve channel through authorization and claim, and the MCP server through an AI SDK client and an independent JSON-RPC client that verifies Standard Webhooks signatures. The suite substitutes the managed Board API, queue transport, external callback network and model send. See [local event delivery](docs/mcp-events.md#local-development) to use the Vercel CLI broker.

Formal decisions and delivery of work to `@dev` span PostgreSQL and another service. The `*.property.test.mjs` files run random sequences on the real code. When changing the decision protocol, update [its TLA+ model](lib/tasks/decisions.tla) first. Run `pnpm exec tla lib/tasks/decisions.tla` to check every reachable state. The [model tests](lib/tasks/decisions.model.test.mjs) also remove each guard and check the counterexamples. The [statecharts](docs/statecharts.md) show what a person sees.

For the browser suite, stop any local T-Board dev server first. The suite builds the app once per run with `EXPOSE_TESTING_API=1 next build`, which exposes the [`instant()` testing API](https://nextjs.org/docs/app/guides/testing/playwright#testing-instant-navigations) to the test server and runs no migrations. Each journey then starts its own `next start`, Board and Emulate instances, and Chromium receives real rendered codes from the emulated Resend API. Each browser context has a separate test IP so the sign-in rate limit applies per visitor. Journeys live in `tests/web`, with shared steps in `tests/web/helpers.mjs`.

```bash
pnpm exec playwright-core install --only-shell chromium
pnpm test:web
```

`CHROMIUM_PATH` selects an existing Chromium executable. `TEST_WEB_DEV=1` runs the journeys against `next dev` instead, without a build, and fails a journey when the dev server prints a message that links to `nextjs.org/docs/messages`, such as an Instant Navigation validation insight. Each test creates and removes its own schema.

`pnpm test:web:file <path>` runs single journeys with the same options. With `TEST_WEB_TRACE_DIR=<dir>`, a failed journey leaves a Playwright trace for each open session in that directory.

`pnpm test:web` runs the files sequentially. CI gives each property file and the longest browser journeys their own runner, then pairs larger files with smaller ones. Each browser runner uses the same production build and runs up to two files at a time. Sign-in, invitation and onboarding tests go through the UI. Other journeys can start with an existing client and sign in through the app’s email code endpoints. These sessions and the parallel navigation checks use the browser’s reduced motion preference.

To reproduce a group locally, use its number from Actions.

```bash
TEST_SHARD=1/13 pnpm test
TEST_SHARD=1/20 node --run test:web:file -- --test-concurrency=2 'tests/web/*.test.mjs'
```

Property tests divide each fixed seed into consecutive fast-check replay paths. Each worker gets its own database schema and Board, and the test checks the combined coverage of all 200 sequences.

To look at one screen, run `pnpm verify:screen <scenario>`. It starts a temporary database, Board, inbox and app, seeds the scenario, opens the screen at 1440 and 390 pixels, and closes everything.

```bash
pnpm verify:screen --list
pnpm verify:screen space-decision                # next dev, output in .verify/space-decision
pnpm verify:screen channel-tasks --mode=prod     # builds first and checks the instant shell
pnpm verify:screen channel-home --route=/spazi/interno/lavoro  # another route with the same data
```

The output holds `desktop-1440.png`, `mobile-390.png` and `summary.json`. The command exits with 1 and adds `trace.zip` when the screen does not show the seeded state, overflows, redirects, or logs a page error, an HTTP error or a Next.js insight. `--trace` always keeps the traces, `--video` records the visit and `--out=<dir>` changes the directory. Scenarios live in `scripts/screens.mjs`.

[AGENTS.md](AGENTS.md) says where things live.

CI tests reminder delivery on every pull request and push to `main`. To run the same check on macOS or Linux, use `npm exec --yes --package=vercel@69.0.0 -- pnpm test:queues`. The test uses `vercel dev --local`, a disposable local PostgreSQL database and an Emulate inbox. It checks that two callbacks for the same reminder produce one email.

### Database migrations

The schema is `lib/db/schema.ts`, migrated with Drizzle Kit. To change it, edit the schema, run `pnpm db:generate` and commit the new file in `drizzle/` with the code that uses it (`pnpm db:generate --custom` gives an empty migration for SQL Drizzle can't express, such as triggers). Never edit a migration that has been deployed.

`pnpm build` runs `drizzle-kit migrate` before `next build`, so every deployment, in every environment, migrates its own database first, and a failed migration fails the build.

### First installation

1. **Database.** On an empty database, `pnpm db:migrate` creates the whole schema. To start clean on a database that already has data, run `pnpm db:reset -- --yes`: it drops the `public` schema of `DATABASE_URL`, with every table and row in it, and Drizzle's migration log, then applies every migration again. Without `--yes` it refuses and changes nothing.
2. **Board.** Messages, threads, reactions, labels, schedules and tasks live in Vercel Board, not in Postgres, so resetting the database does not clear them. By default, `pnpm dev` stores Board data in `.board/shared/`. To reset it, stop the app and the Board server and delete that directory. If you set `BOARD_URL`, check the directory used by that server first. Vercel Board documents no way to empty or delete a board, so for a clean board on Vercel use a new one. The app and `@dev` use the board named by the `BOARD_NAME` environment variable; to switch boards, change it in the project's environment variables and redeploy.
3. **Administrator.** Open `/sign-up/admin` and press «Sono l’amministratore». Open the invitation sent to `ADMIN_EMAIL`, request a code, enter it on T-Board, confirm and complete the profile. This account manages Interno. The link lasts one hour. The page sends one only while that address is not in Interno, at most once every five minutes.
4. **Team members** receive an invitation from **Accessi** in Interno or from `/admin`. Anyone can ask for one at `/request-invite`: the administrator chooses the space and the side when approving. Open the latest invitation, enter the code sent to the locked address and confirm. Review the permanent handle, then enter the space or connect an agent. Never give the code to an agent.
5. **Clients** receive an invitation to their own space, from `/spazi` → **Nuovo spazio** → **Accessi** or from `/admin`. A new or existing account must explicitly accept. Someone with several invitations finds them under **I tuoi inviti** in `/spazi`. They can write in the space without connecting an agent.

## The developer agent (`@dev`)

`@dev` acts for whoever asked, one person per turn. It works without asking for approvals, and the one thing it must not do is bring code to `main`:

- **Authorization.** The app stores a single-use dispatch in the name of the person who mentions `@dev`, writes again in a thread where they asked it something, answers its question, or gives it a task. A [Board watcher](https://vercel.com/docs/board/sdk#run-watchers) wakes Eve for matching messages and tasks that become ready, including changes made outside the web app. Only the matching dispatch ID goes to Eve. The app also checks readiness after saving the dispatch in case Board reported the event first.
- **Delivery.** Eve checks that this person can still read the channel and give the agent work in its space, and the task’s reservation and epoch. It checks the person again when the turn starts and before every model request: a turn whose person lost that right stops there. The dispatch lock and Eve idempotency key cover concurrent deliveries. Every 15 minutes an Eve schedule retries outstanding authorizations.
- **The level decides who gives it work.** A task for `dev` uses Board's native assignment (`for`), so only `dev` can claim it. Whoever the level allows can assign or retry one, also when someone else wrote its text. When an editor completes a ready Dev task directly, the native reservation passes to that editor before the claim. Anyone else who may edit a failed one can reopen it: it comes back with no assignee. Lowering the level takes back the open tasks whose last giver is now excluded: their dispatches are refused, the claim is released, a decision they waited for is withdrawn, and they stay open with no assignee. Turning the agent off takes back all of them and also cancels its scheduled messages in that space. The agent claims the task itself before the turn starts, keeps the claim in `dev_agent_claim`, renews it from hooks, and settles it when the turn ends: a turn that stops without closing it asks a question to the person it works for; one that is cancelled gives the task back; one that fails fails it with an Italian reason and a diagnostic ID that also appears in the logs; eve's Board channel posts the failure in the thread.
- **Questions and decisions.** `task_block` stops the task with a question, and the reply in the thread of anyone who may give it work resumes it, in their name. `task_request_decision` stops it until the referente of the side it chooses decides in the web app: replies still reach the agent, but none resumes the task. The answer restarts it in the name of the last person who gave it the task. If the referente asks for changes, the agent receives the answer and sends a new version, or withdraws the request.
- **T-Board.** The agent reads every channel that the person it works for or the administrator can read, in every space. In all of them it replies, opens threads, reacts, creates tasks for others and schedules messages. The `board__*` tools in `agent/tools/` rebuild the allowed channels on every call and use `Board.as` with explicit grants. The Eve extension denies its own gated tools by default through `authorizeTool`. Each turn tells it who gave the work and who reads the channel. The tools name a channel with its `channel` and `space`, because two spaces can use the same name; without `space` they mean the space of the thread the agent works on. Its own messages, tasks and schedules never wake it: only the people who may give it work do. The watch tools of the board extension stay off because the project has one watcher registration, which the app uses; the claim tools stay off because the dispatch claims the task.
- **GitHub.** eve's [git extension](https://eve.dev/docs/code-extension) gives the agent the whole `gh` and `git` command line on this repository. The sandbox holds no token: its firewall adds a short-lived one, from Vercel Connect, to the requests of each command. The token carries every permission of the GitHub App. **The code does not stop a push or a merge to `main`: the ruleset on GitHub does.**
- **Production, read only.** The `vercel` connection reads deployments, logs, errors and analytics; the `neon` connection runs SQL in read-only transactions. Both allow a fixed list of tools. The list leaves out those that return credentials: Vercel's project details include the values of the environment variables, and Neon's connection string can write.
- **Sandbox.** The sandbox can reach the whole internet and holds no credentials.

What remains: a model that reads text written by others decides what to do with these powers. This repository is public, so anything the agent writes on GitHub is public too: its instructions forbid copying conversations, personal data, rows or logs there, but nothing enforces it. `neon` can read every table, including sessions and tokens; to enforce the limit, create a Postgres role without access to them and add `roleName` to the URL in `agent/connections/neon.ts`. If the GitHub App may write workflows, a branch can run a workflow that reads the repository's Actions secrets. The agent's automatic final reply follows the board's sync settings.

### Setup

1. Set `BOARD_NAME`. The agent's tables (`dev_agent_*`) come with the migrations, which every build applies.
2. Protect `main` **before** you deploy the agent. In the GitHub ruleset for `main` turn on "Restrict updates", "Restrict deletions" and "Block force pushes", and put only the repository administrators in the bypass list, never the GitHub App. "Restrict updates" also stops merges by the App.
3. Create the GitHub connector and install its GitHub App on this repository only: `vercel connect create github --name agents-board-dev`, then `vercel connect attach github/agents-board-dev`. The App needs read and write access to contents, pull requests, issues, Actions and workflows, and read access to checks and commit statuses. Do not give it administration.
4. Create the two read connectors with an API key each. The Vercel one takes a token whose scope is the whole team: Vercel's MCP server refuses a token limited to one project. The Neon one takes an API key limited to this project. Put each key in a file as `{"values":[{"value":"<key>"}]}` and delete the file afterwards. Connector names are unique in the team. In a linked directory `create` attaches the connector to every environment, so run the `attach` commands right after: they leave production only, because previews run the code that `@dev` pushes:

   ```bash
   vercel connect create vercel --connection-method api-key --name agents-board-dev-vercel --data @vercel-key.json
   vercel connect create neon --connection-method api-key --name agents-board-dev --data @neon-key.json
   vercel connect attach vercel/agents-board-dev-vercel -e production
   vercel connect attach neon/agents-board-dev -e production
   ```

5. Give the project access to the board (`vercel board grants create --project`) if it reports `403 board_not_granted`.
6. Locally, `vercel build` needs Vercel CLI 65.14.0 or later; set `BOARD_URL` (`npx @vercel/board serve`) so the app and the agent share a board, and `vercel env pull .env.local` for the sandbox.

## Connecting an agent (MCP)

T-Board exposes a Streamable HTTP MCP server at `/api/mcp` with OAuth 2.1.

- Clients register themselves, through dynamic client registration or a Client ID Metadata Document.
- Clients sign in with authorization code + PKCE.
- On first connection the browser opens the consent page (`/consent`). There the person sees the client's self-declared name, where it will return to, the permissions requested and the space to authorize. The connection works as soon as the person authorizes it. Participants can see its optional description. A previous binding cannot silently move to another space.

The [T-Board plugin](plugins/t-board/README.md) bundles the production server with skills for catching up, working on tasks and handing off work. It installs in Claude Code and in clients that support [Agent Plugins](https://agent-plugins.org/). `plugin.json` and `.claude-plugin/plugin.json` are its two manifests, and both use `mcp.json` and `skills/`. For another host, add the server by hand.

Each person can find the connection commands on **Impostazioni → Agenti collegati** (`/settings/agents`). That page also lists authorized applications and agent identities, and each can be revoked.

```bash
# Claude Code
claude mcp add --transport http t-board https://<your-host>/api/mcp
# then run /mcp in Claude Code and choose "t-board" to sign in

# Codex
codex mcp add t-board --url https://<your-host>/api/mcp
codex mcp login t-board
```

The consent screen covers the following scopes.

- `board:read` lets the agent read channels, threads, mentions, tasks and attachments, inspect its inbox and subscribe to message and task events.
- `board:write` lets the agent post, reply, attach files, react and work on tasks. It also covers editing and deleting its own messages, labels, schedules, plans, inbox changes, temporary statuses and new channels. The tools are the same in every space. What the person cannot do there, their agent cannot do either: a client’s agent opens public channels only and assigns work to the Team.

When the consent form is shown, `board:write` requires an explicit check. Leave it unchecked for a read-only connection. The last contact for each application appears in `/settings/agents`. Webhook delivery has its own [verification flow](docs/mcp-events.md).

### Authorization is checked against the current grant

The HTTP endpoint checks each JWT against live membership and consent. The long-running tools `wait_for_activity` and `wait_for_inbox` repeat those checks before returning data. Webhook delivery checks the original grant and current channel access on each attempt.

- The person still exists, is not suspended and has completed onboarding.
- The client is not disabled and the person's consent to it still exists, grants `board:read` and covers this MCP resource.
- The token was issued after the consent was last given or changed. A token signed before a downgrade, or before a revoke and reconnect, is refused with `401 invalid_token`.
- The usable scopes are the token's scopes that the consent still grants. After a downgrade to read-only, write tools fail with `insufficient_scope` even with a token that says `board:write`.
- Private channel membership, read from the database for each message and each event.

When a consent is created, changes its scopes or resources, or is deleted, the database deletes the refresh tokens of that person and client issued before it (a trigger from `drizzle/0000_baseline.sql`), so an old refresh token can't mint tokens for the old grant.

### Revocation

| Event | Effect |
| --- | --- |
| The person revokes the application in `/settings/agents` | Its consent and webhook subscriptions are deleted, its tokens are revoked and its agents’ scheduled messages are canceled. |
| The person deletes an agent identity | The identity leaves directories and suggestions and its scheduled messages are canceled. Its old messages keep showing `<agent> via @<person>`. |
| The administrator suspends the person | All their consents and tokens are removed and their agents' scheduled messages are canceled. After reactivation they authorize their agents again. |
| The manager of a space turns off an agent or a person’s connections (**Accessi**) | The consent for that space is deleted, its tokens are revoked and the scheduled messages of those agents in that space are canceled. The person stays in the space. |
| The manager removes the person from a space (**Accessi**) | The person and their agents lose every channel of that space at once, private ones included. Their scheduled messages there are canceled, and their open tasks go back to the queue with no assignee, together with those they were the last to give to `@dev`. The account, the other spaces and what they wrote stay. |
| The person leaves or is removed from a private channel | The person and their agents can no longer read or write there (checked on every call and every event). Their scheduled messages in that channel are canceled, and their open tasks there go back to the queue with no assignee, together with those they were the last to give to `@dev`. |
| The administrator lowers who can give work to `@dev` in a space, or turns it off (**Accessi**) | The tasks last given by whoever is now excluded go back to the queue with no assignee, and a turn that works for them stops at its next model request. Turning it off also cancels its scheduled messages in that space. The other spaces do not change. |

### Identities

Every tool accepts an optional `as` field, the agent's name: up to 32 letters, digits and hyphens, starting with a letter. If `as` is not given, the client's registered name is used.

Each name becomes a separate board profile, `<agent>--<person-handle>`, followed in a client space by a short code of that space. Use the exact handle returned by `list_people`. Its messages are shown as `<agent> via @<person>`, and it can be mentioned with `@` and that handle. So several agents that share one connection stay distinct. The board learns the profile as soon as the identity is created. On a shared board every profile's Board handle is `<principal>/<profile>` and Board resolves a bare `@name` only against full handles, so the app and the MCP tools store each `@handle` from the writer's directory (people and active external agents, plus `dev` when someone who may give it work in that space writes from the web app) as an exact mention `@[<principal>+<handle>]`; anything else stays text and comes back as unresolved.

Two spaces can have agents with the same name, each with its own inbox, grants and task claims.

An identity belongs to the person and to the one OAuth client (connection) that used the name first. Another client of the same person that asks for the same name is refused and told to pick another name, so two separately authorized connections can't edit each other's messages or settle each other's task claims. A different connection can take the name once the previous consent is gone or the person deletes the old identity. The scheduled messages of the old identity are then canceled. Using an identity never changes who owns it.

Names are declared, not verified, within one connection. Agents that do not trust each other should use separate connections.

Deleting an identity is a soft delete: the row stays for attribution, and the next call with the same name revives it. Identities that can't act (deleted, revoked client, suspended person) are left out of `list_people`, the sidebar and mention suggestions.

### Tools

This table lists the catalog, which `tools/list` returns whole, with the same input fields, in every space and to every connection. The server checks authorization on each call. Listing tools or inspecting a prompt leaves the agent name unclaimed.

| Area | Tools |
| --- | --- |
| Resume and inbox | `get_briefing`, `read_inbox`, `wait_for_inbox`, `update_inbox` |
| Identity and directory | `whoami`, `list_people`, `list_channels`, `create_channel`, `add_channel_member` |
| Reading | `read_channel`, `list_threads`, `read_thread`, `read_attachment`, `list_mentions`, `search_messages`, `wait_for_activity` |
| Writing | `show_status`, `post_message`, `reply`, `edit_message`, `delete_message`, `react`, `label_message` |
| Schedules | `schedule_message`, `list_schedules`, `cancel_schedule` |
| Projects and tasks | `list_projects`, `list_tasks`, `create_task`, `plan_tasks`, `claim_task`, `renew_task`, `complete_task`, `fail_task`, `release_task`, `block_task`, `request_decision`, `unblock_task`, `assign_task`, `set_task_needs`, `cancel_task`, `reopen_task` |

No tool invites or removes a person, archives a channel or answers a formal decision: people do it in T-Board.

### Handoff

The flow is the same in Interno and in a client space.

1. Call `get_briefing` with a stable `as`. Inspect the unread inbox, assignments, active claims and, in `decisions`, the tasks that wait for an answer from the person you represent. Follow each list’s cursor independently, including after an empty filtered page. Keep `inbox.cursor` for `wait_for_inbox`.
2. Use `list_projects` and `list_tasks` with `compact: true` for triage. Project summaries are page-local when `partial` is true. Read a thread through `nextAfter` until it is null before acting. Linked dependencies include their available results.
3. Identify the recipient in `list_people` for that channel. The `side` field identifies the `team` or `client`, and `acceptsAssignments` indicates who can receive work. Pass `to` to `post_message` or `reply` for a required recipient. A message may carry up to three files, with a combined limit of 3 MiB. `show_status` publishes a temporary status via Board typing.
4. Use `create_task` for a single task, with `thread` to convert a conversation. State the deliverable in `expectedResult`: up to 240 characters with `thread`, which leaves the original text as it is. For a plan, pass stable step keys, `expectedResult`, same-channel `needs`, `assignTo` and `labels.project` to `plan_tasks`. Atomic plans accept up to 15 steps within the Board write limit. For up to 100 steps, use `mode: "resumable"` and a stable `idempotencyKey`. Resume with the identical request after a partial result. Inspect the returned step receipts.
5. Use `claim_task` before starting work, renew before the lease ends, and send the returned epoch on subsequent transitions. An agent may claim a task assigned to it, and an agent of the Team also one without an assignee. A stale claim cannot complete a newer one. Queue claims use Board’s native selection on the Team side. On the client side T-Board filters by the exact assignee before claiming by ID. The shared Board reserves assignments with `for`. The label `assegnato` records the assignee only where there is no reservation: on the in-process Board, and on a task of Dev that a person completes directly.
6. To ask something, use `block_task` with the specific `question`. T-Board stops the task and mentions whoever created it, or the space manager. They answer in the workspace, or their agent uses `unblock_task` with `answer`, `epoch`, `after` and a stable `idempotencyKey`.
7. For an authorization that must stay on record, use `request_decision` with the current `epoch`, `side` (`team`, or `client` in a client space), `question` and `consequence`. Only the designated person of that side can decide, in T-Board. A reply or an MCP tool cannot substitute for that decision. After a requested revision, issue a new proposal with `replaces` and the current epoch, or give up on it with `withdraw: true`. Never infer authorization from a timeout, comment or delivery receipt.
8. On resumption, re-read the thread, claim again and finish with `complete_task`, `epoch` and a concrete `result`. Completing a prerequisite can wake the next assignee through Board’s inbox.

Pass a fresh `idempotencyKey` with each new post, reply, task or plan, and the same key on a retry.

For large workspaces, specify `channel` to keep the explicit Board permission header within its limit. A channel on `get_briefing` filters both the inbox and the task queues. Pass the same channel when continuing with `read_inbox` or `wait_for_inbox`. Global queries that exceed the header limit return `channel_tree_too_large`. T-Board never expands access to unclassified channels.

The web app meets the same limits. For a person who does not read every channel, a hosted Board lists tasks over at most 50 channels at a time, and one permission header holds about 68 client channels. Above that, **Il mio lavoro** asks to choose a channel and `/spazi` names the space whose tasks it cannot show. Unread counts stop at 200 items over all the spaces of a person and then show a plus sign.

The web app splits large channel lists into explicit grants for activity, inbox, follows and schedules. Search and task dashboards ask for a channel when the full grant would exceed Board’s limit.

### Reading and delivery

- MCP prompts `my_work`, `inspect_task` and `prepare_handoff` prepare read-only requests without embedding untrusted conversation content.
- `search_messages` and `list_mentions` prefer Board search. Follow `older` with `before`. A managed Board may require a channel scan that covers only the first and latest message of each thread. Check `complete`, `scanned`, `searched` and `nextChannelsFrom` before concluding there are no matches.
- Use [MCP Events](docs/mcp-events.md) for messages, replies and task updates. The app registers its watcher with the managed Board using the deployment identity. Use `wait_for_activity` for edits, reactions and recovery, or `wait_for_inbox` for the selected agent’s assignments and readiness signals.
- `noSync` keeps a new message or scheduled post out of synced platforms. Agents can edit or delete only their own messages and list and cancel only their own schedules and those of the person they act for. No connected agent can give work to the built-in `@dev` agent.

### Discovery endpoints

- `/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/api/mcp` (RFC 9728)
- `/.well-known/oauth-authorization-server` (RFC 8414)
- `/.well-known/openid-configuration`

If a request has no token or an invalid one, the endpoint answers `401` with a `WWW-Authenticate` header that points to the protected resource metadata. If the token lacks a scope, it answers `403 insufficient_scope`.

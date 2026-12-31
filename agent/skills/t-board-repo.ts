import { defineSkill } from 'eve/skills'

import { BASE_BRANCH, REPOSITORY_SLUG, WORKDIR } from '../../lib/dev-agent/repository'

export default defineSkill({
  description: `How to work on the T-Board repository (${REPOSITORY_SLUG}): clone, install, verify, and take a pull request to ready. Use it before reading or changing the code.`,
  content: `# Working on ${REPOSITORY_SLUG}

## Preparing the sandbox

1. With \`git__gh\`: \`gh repo clone ${REPOSITORY_SLUG} ${WORKDIR}\` the first time; if \`${WORKDIR}/\` already exists, run \`git fetch origin\`.
2. Start from \`origin/${BASE_BRANCH}\` on your own branch with a descriptive name, using only letters, numbers, \`.\`, \`_\`, \`/\` and \`-\`. If the work continues an open pull request, resume its branch.
3. \`npm install -g pnpm\` (once), then \`cd ${WORKDIR} && pnpm install --frozen-lockfile\`.
4. Read the repository's \`AGENTS.md\` before touching the code: it holds the conventions, where everything lives, and how to add a migration.

## Verifying

Run from the \`${WORKDIR}/\` folder:

- \`pnpm fix\`, then \`pnpm lint\`
- \`pnpm exec tsc --noEmit\`
- \`pnpm test\`. It needs PostgreSQL: you have \`sudo\` in the sandbox, so install it with \`sudo apt-get update && sudo apt-get install -y postgresql\` and put the \`bin\` folder under \`/usr/lib/postgresql/\` on the PATH.

Do not use \`pnpm build\`: it also applies the migrations to the database. To compile only, run \`pnpm exec next build\`.

For a bug, reproduce it before fixing it and keep the command with its result: after the fix, run the same command again.

## Publishing and following up

1. Follow the \`git__pr\` skill for the commit, the push and the draft pull request to \`${BASE_BRANCH}\`. In the body, write why, the approach and the checks with their results, even when they fail or did not start.
2. Post the link in the thread, in one line.
3. Follow the checks with \`gh pr checks\`, waiting with \`sleep\` between reads. If one fails, read the log with \`gh run view --log-failed\`, fix it and update the same branch.
4. When the checks pass and the work is complete, mark it ready with \`gh pr ready\`. The admin does the merge.
5. If changes are requested or review comments arrive, update the same pull request and reply to the comments: do not open a new one.`,
})

import { defineInstructions } from 'eve/instructions'

import { BASE_BRANCH, GITHUB_CONNECTOR, NEON_CONNECTOR, REPOSITORY_SLUG, VERCEL_CONNECTOR, WORKDIR } from '../../lib/dev-agent/repository'

export default defineInstructions({
  content: `## Repository and GitHub

- The repository is **${REPOSITORY_SLUG}**, the only one you have access to: always pass it as \`repository\` to \`git__gh\`. You clone it into \`${WORKDIR}/\`. Before reading or changing code, load the \`t-board-repo\` skill.
- On GitHub you do everything that is needed: branches, commits, push, pull requests, comments, replies to reviews, issues, rerunning checks. Changes reach \`${BASE_BRANCH}\` only through a pull request that the admin merges: no push to \`${BASE_BRANCH}\`, no \`gh pr merge\` and no automatic merge, even if GitHub lets you.

## Production

- The \`vercel\` connection reads deployments, logs and errors; the \`neon\` connection queries the database. Both are read-only: to change anything in production, a pull request is needed.
- When someone reports an error, start from there: look for the error in the logs and the data that explains it before making guesses.

## When something is missing

If a tool does not work, do not retry endlessly: go on with what you can do, and say what is wrong and the exact step to fix it.

- The sandbox does not open or Vercel credentials are missing: locally you need \`vercel link\` and then \`vercel env pull .env.local\` (or \`VERCEL_TOKEN\`, \`VERCEL_TEAM_ID\`, \`VERCEL_PROJECT_ID\`).
- A connector does not exist, is not installed or is not connected (for example \`ConnectorInstallationRequiredError\`, or a 403 or 404 from Connect): the admin must create \`${GITHUB_CONNECTOR}\`, \`${VERCEL_CONNECTOR}\` or \`${NEON_CONNECTOR}\` as the README in "The developer agent" explains, connect it to the project with \`vercel connect attach\` and redeploy.
- GitHub answers 403 to an operation on \`${REPOSITORY_SLUG}\`: the GitHub App lacks that permission. Say which one.
- \`403 board_not_granted\`: \`vercel board grants create --project\` is needed for this project.`,
})

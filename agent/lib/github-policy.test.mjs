// Run with: node --test agent/lib/*.test.mjs (Node 23.6+ strips the types of the .ts modules by itself)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkGitHubCommand, isAgentBranch } from './github-policy.ts'

const repo = 'TommyBez/slack-for-agents'
const run = (command, repository = repo) => checkGitHubCommand({ argv: command.split(' '), repository })
const allowed = (command, repository) => assert.equal(run(command, repository).ok, true, command)
const denied = (command, repository) => assert.equal(run(command, repository).ok, false, command)

test('every command must declare this repository', () => {
  denied('git fetch origin', null)
  denied('git fetch origin', 'TommyBez/other')
  denied('gh pr list', 'vercel/next.js')
  allowed('gh pr list', 'tommybez/Slack-For-Agents')
})

test('agent branches are dev-agent/<id> only', () => {
  assert.equal(isAgentBranch('dev-agent/123'), true)
  assert.equal(isAgentBranch('refs/heads/dev-agent/fix-login'), true)
  assert.equal(isAgentBranch('main'), false)
  assert.equal(isAgentBranch('dev-agent/'), false)
  assert.equal(isAgentBranch('dev-agent/../main'), false)
  assert.equal(isAgentBranch('feature/dev-agent/x'), false)
})

test('git reads are allowed, other repositories are not', () => {
  allowed('git clone https://github.com/TommyBez/slack-for-agents.git repo')
  allowed('git -C repo fetch origin main')
  allowed('git -C repo pull origin main')
  allowed('git ls-remote origin')
  denied('git clone https://github.com/evil/repo.git')
  denied('git fetch https://github.com/evil/repo.git')
  denied('git clone --mirror https://github.com/TommyBez/slack-for-agents.git')
  denied('git -c core.sshCommand=sh fetch origin')
  denied('git fetch --upload-pack=sh origin')
  denied('git status')
})

test('pushes go only to dev-agent branches, never forced', () => {
  allowed('git -C repo push -u origin dev-agent/42')
  allowed('git push origin HEAD:dev-agent/42')
  allowed('git push origin refs/heads/dev-agent/42:refs/heads/dev-agent/42')
  denied('git push origin main')
  denied('git push origin HEAD:main')
  denied('git push origin dev-agent/42:main')
  denied('git push origin')
  denied('git push')
  denied('git push --force origin dev-agent/42')
  denied('git push -f origin dev-agent/42')
  denied('git push --force-with-lease origin dev-agent/42')
  denied('git push origin +dev-agent/42')
  denied('git push origin :dev-agent/42')
  denied('git push --delete origin dev-agent/42')
  denied('git push --mirror origin')
  denied('git push --all origin')
  denied('git push --tags origin')
  denied('git push https://github.com/evil/repo.git dev-agent/42')
})

test('pull requests are drafts from dev-agent/* into main', () => {
  allowed('gh pr create --draft --title T --body-file /tmp/b.md --base main --head dev-agent/42')
  allowed('gh pr create -d -B main -H dev-agent/42 --title T --body-file b.md')
  denied('gh pr create --title T --base main --head dev-agent/42')
  denied('gh pr create --draft --base develop --head dev-agent/42')
  denied('gh pr create --draft --base main --head feature/x')
  denied('gh pr create --draft --base main')
  denied('gh pr create --draft --base main --head dev-agent/42 --repo evil/repo')
  denied('gh pr merge 12')
  denied('gh pr ready 12')
  denied('gh pr edit 12 --base develop')
  denied('gh pr close 12')
})

test('gh reads are allowed, writes are not', () => {
  allowed('gh pr view 12')
  allowed('gh pr checks 12')
  allowed('gh pr diff 12 --repo TommyBez/slack-for-agents')
  allowed('gh issue view 3')
  allowed('gh run view 99')
  allowed('gh repo view')
  allowed('gh repo clone TommyBez/slack-for-agents')
  denied('gh repo clone evil/repo')
  denied('gh repo delete TommyBez/slack-for-agents')
  denied('gh issue create --title x')
  denied('gh run rerun 99')
  denied('gh secret list')
  denied('gh auth token')
})

test('gh api reads only this repository', () => {
  allowed('gh api repos/TommyBez/slack-for-agents/pulls')
  allowed('gh api /repos/TommyBez/slack-for-agents/commits/main --jq .sha')
  denied('gh api -X POST repos/TommyBez/slack-for-agents/issues')
  denied('gh api --method DELETE repos/TommyBez/slack-for-agents/git/refs/heads/main')
  denied('gh api repos/TommyBez/slack-for-agents/issues -f title=x')
  denied('gh api user/repos')
  denied('gh api graphql')
})

test('signed commits land only on dev-agent branches', () => {
  allowed('gh-signed-commit --repo TommyBez/slack-for-agents --branch dev-agent/42 --base main -m fix')
  allowed('gh-signed-commit --repo TommyBez/slack-for-agents --branch dev-agent/42 --merge main')
  denied('gh-signed-commit --repo TommyBez/slack-for-agents --branch main -m fix')
  denied('gh-signed-commit --branch dev-agent/42 -m fix')
  denied('gh-signed-commit --repo evil/repo --branch dev-agent/42 -m fix')
  denied('gh-signed-commit --repo TommyBez/slack-for-agents --branch dev-agent/42 --base develop -m fix')
})

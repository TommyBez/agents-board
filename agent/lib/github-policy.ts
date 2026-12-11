// Which GitHub commands the developer agent may run with the brokered credential. Pure, so the
// node:test suite next to this file covers it. Anything not explicitly allowed is denied.

/** The only repository the agent works on. */
export const REPOSITORY = 'TommyBez/slack-for-agents'
/** The only base branch it opens pull requests against, and never pushes to. */
export const BASE_BRANCH = 'main'
/** Every branch the agent pushes lives under this prefix. */
export const BRANCH_PREFIX = 'dev-agent/'

export interface GitHubCommand {
  /** argv as eve parsed it: `gh …`, `git …` or `gh-signed-commit …`. */
  readonly argv: readonly string[]
  /** The `owner/name` the command declared, or null when it declared only an owner or nothing. */
  readonly repository: string | null
}

export type PolicyResult = { readonly ok: true } | { readonly ok: false; readonly reason: string }

const allow: PolicyResult = { ok: true }
const deny = (reason: string): PolicyResult => ({ ok: false, reason })

const sameRepository = (value: string | null | undefined): boolean => typeof value === 'string' && value.toLowerCase() === REPOSITORY.toLowerCase()

const REPOSITORY_URLS = new Set([`https://github.com/${REPOSITORY}`, `https://github.com/${REPOSITORY}.git`].map((url) => url.toLowerCase()))

/** A pushable branch name: `dev-agent/<id>` with a safe, non-empty id. */
export function isAgentBranch(name: string): boolean {
  const branch = name.startsWith('refs/heads/') ? name.slice('refs/heads/'.length) : name
  if (!branch.startsWith(BRANCH_PREFIX)) return false
  const id = branch.slice(BRANCH_PREFIX.length)
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/.test(id) && !id.includes('..') && !id.endsWith('/') && !id.endsWith('.lock')
}

/** Reads `--flag value`, `--flag=value` and short `-f value` forms. */
function flagValues(args: readonly string[], names: readonly string[]): string[] {
  const values: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    for (const name of names) {
      if (arg === name && i + 1 < args.length) values.push(args[i + 1])
      else if (name.startsWith('--') && arg.startsWith(`${name}=`)) values.push(arg.slice(name.length + 1))
    }
  }
  return values
}

const hasFlag = (args: readonly string[], names: readonly string[]): boolean =>
  args.some((arg) => names.some((name) => arg === name || (name.startsWith('--') && arg.startsWith(`${name}=`))))

// ---- git ----

const GIT_NETWORK = new Set(['clone', 'fetch', 'pull', 'ls-remote', 'push'])
// Options that run programs or rewrite configuration: never through the credentialed tool.
const GIT_DANGEROUS = ['-c', '--config', '--config-env', '--exec-path', '--upload-pack', '--receive-pack', '-u', '--exec', '--git-dir', '--work-tree', '--template', '--separate-git-dir']
const PUSH_FLAGS = new Set(['--set-upstream', '--porcelain', '--dry-run', '-n', '-v', '--verbose', '-q', '--quiet', '--atomic', '--no-verify'])

function gitRemoteOk(remote: string): boolean {
  return remote === 'origin' || REPOSITORY_URLS.has(remote.toLowerCase())
}

function checkPush(args: readonly string[]): PolicyResult {
  const positional: string[] = []
  for (const arg of args) {
    if (arg === '-u') continue // --set-upstream for push, not --upload-pack
    if (arg.startsWith('-')) {
      if (!PUSH_FLAGS.has(arg)) return deny(`git push ${arg} non è consentito.`)
      continue
    }
    positional.push(arg)
  }
  const [remote, ...refspecs] = positional
  if (!remote || !gitRemoteOk(remote)) return deny('git push deve indicare il remote origin di questo repository.')
  if (refspecs.length === 0) return deny('git push deve indicare il branch dev-agent/<id> da pubblicare.')
  for (const refspec of refspecs) {
    if (refspec.startsWith('+')) return deny('Il force push non è consentito.')
    const [source, destination = source, extra] = refspec.split(':')
    if (extra !== undefined || !source || !destination) return deny(`Refspec non consentito: ${refspec}.`)
    if (!isAgentBranch(destination)) return deny(`Si può pubblicare solo su branch ${BRANCH_PREFIX}<id>.`)
  }
  return allow
}

function checkGit(argv: readonly string[]): PolicyResult {
  let args = argv.slice(1)
  // Leading `-C <dir>` is the only global option allowed.
  while (args[0] === '-C' && args.length > 1) args = args.slice(2)
  const [subcommand, ...rest] = args
  if (!subcommand || !GIT_NETWORK.has(subcommand)) return deny(`git ${subcommand ?? ''} non serve il token: usalo nella shell normale.`.trim())
  if (subcommand !== 'push' && rest.some((arg) => GIT_DANGEROUS.some((flag) => arg === flag || arg.startsWith(`${flag}=`)))) return deny('Opzioni git che eseguono programmi o cambiano la configurazione non sono consentite.')
  if (subcommand === 'push') return checkPush(rest)
  if (rest.some((arg) => ['--mirror', '--bare'].includes(arg))) return deny('Clone mirror o bare non consentiti.')
  const urls = rest.filter((arg) => /^[a-z+]+:\/\/|^git@/i.test(arg))
  if (urls.some((url) => !REPOSITORY_URLS.has(url.toLowerCase()))) return deny(`Solo il repository ${REPOSITORY}.`)
  if (subcommand === 'clone' && urls.length !== 1) return deny(`Clona con l'URL https://github.com/${REPOSITORY}.git.`)
  return allow
}

// ---- gh ----

const READ_PR = new Set(['view', 'list', 'diff', 'checks', 'status'])
const READ_ISSUE = new Set(['view', 'list'])
const READ_RUN = new Set(['list', 'view'])
const API_WRITE_FLAGS = ['-f', '-F', '--field', '--raw-field', '--input']

function checkGhRepoFlag(args: readonly string[]): PolicyResult {
  const repos = flagValues(args, ['--repo', '-R'])
  return repos.every(sameRepository) ? allow : deny(`Solo il repository ${REPOSITORY}.`)
}

function checkPrCreate(args: readonly string[]): PolicyResult {
  if (!hasFlag(args, ['--draft', '-d'])) return deny('Le pull request vanno aperte come bozza (--draft).')
  if (hasFlag(args, ['--web', '-w', '--fill-verbose'])) return deny('Opzione non consentita per gh pr create.')
  const bases = flagValues(args, ['--base', '-B'])
  if (bases.length !== 1 || bases[0] !== BASE_BRANCH) return deny(`Apri la pull request con --base ${BASE_BRANCH}.`)
  const heads = flagValues(args, ['--head', '-H'])
  if (heads.length !== 1 || !isAgentBranch(heads[0])) return deny(`Apri la pull request con --head ${BRANCH_PREFIX}<id>.`)
  return checkGhRepoFlag(args)
}

function checkApi(args: readonly string[]): PolicyResult {
  const methods = flagValues(args, ['--method', '-X'])
  if (methods.some((method) => method.toUpperCase() !== 'GET')) return deny('gh api è consentito solo in lettura (GET).')
  if (hasFlag(args, API_WRITE_FLAGS)) return deny('gh api con campi o input non è consentito: diventerebbe una scrittura.')
  const path = args.find((arg) => !arg.startsWith('-'))?.replace(/^\/+/, '') ?? ''
  if (path === 'graphql') return deny('gh api graphql non è consentito.')
  const prefix = `repos/${REPOSITORY}`.toLowerCase()
  const lower = path.toLowerCase()
  return lower === prefix || lower.startsWith(`${prefix}/`) ? allow : deny(`gh api solo su repos/${REPOSITORY}/….`)
}

function checkGh(argv: readonly string[]): PolicyResult {
  const [, group, action, ...rest] = argv
  switch (group) {
    case 'pr':
      if (action === 'create') return checkPrCreate(rest)
      if (action && READ_PR.has(action)) return checkGhRepoFlag(rest)
      return deny(`gh pr ${action ?? ''} non è consentito: solo bozze e letture.`)
    case 'issue':
      return action && READ_ISSUE.has(action) ? checkGhRepoFlag(rest) : deny('Su issue solo letture.')
    case 'run':
      return action && READ_RUN.has(action) ? checkGhRepoFlag(rest) : deny('Su GitHub Actions solo letture.')
    case 'repo':
      if (action === 'view') return checkGhRepoFlag(rest)
      if (action === 'clone') return sameRepository(rest[0]) ? allow : deny(`Si clona solo ${REPOSITORY}.`)
      return deny(`gh repo ${action ?? ''} non è consentito.`)
    case 'api':
      return checkApi(argv.slice(2))
    default:
      return deny(`gh ${group ?? ''} non è consentito.`)
  }
}

// ---- gh-signed-commit ----

function checkSignedCommit(argv: readonly string[]): PolicyResult {
  const args = argv.slice(1)
  const repos = flagValues(args, ['--repo'])
  if (repos.length !== 1 || !sameRepository(repos[0])) return deny(`gh-signed-commit deve indicare --repo ${REPOSITORY}.`)
  const branches = flagValues(args, ['--branch'])
  if (branches.length !== 1 || !isAgentBranch(branches[0])) return deny(`gh-signed-commit pubblica solo su --branch ${BRANCH_PREFIX}<id>.`)
  const bases = flagValues(args, ['--base'])
  if (bases.some((base) => base !== BASE_BRANCH && !isAgentBranch(base))) return deny(`--base deve essere ${BASE_BRANCH} o un branch ${BRANCH_PREFIX}<id>.`)
  return allow
}

/**
 * The repository policy for one brokered command. It never sees who asked: the caller check
 * (administrator only) runs separately, before this.
 */
export function checkGitHubCommand(command: GitHubCommand): PolicyResult {
  if (!sameRepository(command.repository)) return deny(`Dichiara repository: "${REPOSITORY}" in ogni comando.`)
  const [program] = command.argv
  if (program === 'git') return checkGit(command.argv)
  if (program === 'gh') return checkGh(command.argv)
  if (program === 'gh-signed-commit') return checkSignedCommit(command.argv)
  return deny('Comando non consentito.')
}

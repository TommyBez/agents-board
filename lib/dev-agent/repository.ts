// Eve imports this module by relative path: no 'server-only', no '@/' alias.
// The one repository Dev works on. Dev's instructions, skill and tools are generated from these values.
export const REPOSITORY = { owner: 'TommyBez', name: 'agents-board' } as const
export const REPOSITORY_SLUG = `${REPOSITORY.owner}/${REPOSITORY.name}`
export const BASE_BRANCH = 'main'
export const WORKDIR = 'repo'
/** The Vercel Connect connector, as `<provider>/<name>`. */
export const GITHUB_CONNECTOR = process.env.DEV_AGENT_GITHUB_CONNECTOR?.trim() || 'github/agents-board-dev'

/** Directories whose files run with the repository's secrets on GitHub: Dev may not publish them. */
export const FORBIDDEN_DIRECTORIES = ['.github/workflows/', '.github/actions/'] as const

export function publicationBranch(publicationId: string): string {
  return `dev-agent/${publicationId}`
}

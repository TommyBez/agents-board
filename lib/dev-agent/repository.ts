export const REPOSITORY = { owner: 'TommyBez', name: 'agents-board' } as const
export const REPOSITORY_SLUG = `${REPOSITORY.owner}/${REPOSITORY.name}`
export const BASE_BRANCH = 'main'
export const WORKDIR = 'repo'
export const GITHUB_CONNECTOR = process.env.DEV_AGENT_GITHUB_CONNECTOR?.trim() || 'github/agents-board-dev'

export const FORBIDDEN_DIRECTORIES = ['.github/workflows/', '.github/actions/'] as const

export function publicationBranch(publicationId: string): string {
  return `dev-agent/${publicationId}`
}

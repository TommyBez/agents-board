export const REPOSITORY = { owner: 'TommyBez', name: 'agents-board' } as const
export const REPOSITORY_SLUG = `${REPOSITORY.owner}/${REPOSITORY.name}`
export const BASE_BRANCH = 'main'
export const WORKDIR = 'repo'

const connector = process.env.DEV_AGENT_GITHUB_CONNECTOR?.trim()
export const GITHUB_CONNECTOR = connector === undefined || connector === '' ? 'github/agents-board-dev' : connector

export const FORBIDDEN_DIRECTORIES = ['.github/workflows/', '.github/actions/'] as const

export const publicationBranch = (publicationId: string): string => `dev-agent/${publicationId}`

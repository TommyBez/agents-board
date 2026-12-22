export const REPOSITORY_SLUG = 'TommyBez/agents-board'
export const BASE_BRANCH = 'main'
export const WORKDIR = 'repo'

const connector = (configured: string | undefined, fallback: string): string => {
  const uid = (configured ?? '').trim()
  return uid === '' ? fallback : uid
}

export const GITHUB_CONNECTOR = connector(process.env.DEV_AGENT_GITHUB_CONNECTOR, 'github/agents-board-dev')
export const VERCEL_CONNECTOR = connector(process.env.DEV_AGENT_VERCEL_CONNECTOR, 'vercel/agents-board-dev-vercel')
export const NEON_CONNECTOR = connector(process.env.DEV_AGENT_NEON_CONNECTOR, 'neon/agents-board-dev')

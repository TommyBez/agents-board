import 'server-only'
import { createHash } from 'node:crypto'
import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'
import { registerWatcher } from '@/lib/board/watch'
import { MCP_RESOURCE_URL } from '../resource'

// A branch may share PostgreSQL with another environment. Keep subscriptions
// stable across redeployments of the same workspace and isolated everywhere else.
export function workspaceId() {
  const environment = process.env.VERCEL_TARGET_ENV || process.env.VERCEL_ENV
  const branch = environment === 'preview' ? process.env.VERCEL_GIT_COMMIT_REF || process.env.VERCEL_URL : undefined
  return createHash('sha256')
    .update(JSON.stringify([
      MCP_RESOURCE_URL,
      process.env.VERCEL_ORG_ID,
      process.env.VERCEL_PROJECT_ID,
      environment,
      branch,
      process.env.BOARD_NAME?.trim().toLowerCase(),
      process.env.BOARD_URL?.replace(/\/+$/, ''),
    ]))
    .digest('hex')
}

/** The Vercel CLI's local Queues broker, in `vercel dev`. */
export function localQueueBroker() {
  return Boolean(
    process.env.NODE_ENV === 'development' &&
    !process.env.VERCEL_DEPLOYMENT_ID &&
    process.env.VERCEL_CLI_VERSION &&
    process.env.VERCEL_QUEUE_BASE_URL &&
    process.env.VERCEL_QUEUE_TOKEN,
  )
}

// Plain next dev can use a developer's OIDC token to send to hosted Queues.
// Only enable local subscriptions when the Vercel CLI supplies its own broker.
export function eventsEnabled() {
  const deployment = boardDeployment()
  return deployment.hosted ? deployment.watchers : localQueueBroker()
}

export async function eventsAvailable() {
  if (!eventsEnabled()) return false
  try {
    return await registerWatcher(team)
  } catch {
    return false
  }
}

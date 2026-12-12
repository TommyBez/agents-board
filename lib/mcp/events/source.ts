import 'server-only'
import { createHash } from 'node:crypto'
import { team } from '@/lib/board'
import { deployed, registerWatcher, supportsWatchers } from '@/lib/board/watch'
import { MCP_RESOURCE_URL } from '../config'

export const MESSAGE_POSTED = 'messageboard.message.posted'
export const TASK_CHANGED = 'bacheca.task.changed'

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

// Plain next dev can use a developer's OIDC token to send to hosted Queues.
// Only enable local subscriptions when the Vercel CLI supplies its own broker.
export function eventsEnabled() {
  if (deployed()) return supportsWatchers()
  return Boolean(
    process.env.NODE_ENV === 'development' &&
    !process.env.VERCEL_DEPLOYMENT_ID &&
    process.env.VERCEL_CLI_VERSION &&
    process.env.VERCEL_QUEUE_BASE_URL &&
    process.env.VERCEL_QUEUE_TOKEN,
  )
}

export async function eventsAvailable() {
  if (!eventsEnabled()) return false
  try {
    return await registerWatcher(team)
  } catch {
    return false
  }
}

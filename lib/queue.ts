import 'server-only'
import { createHash, createHmac } from 'node:crypto'
import { Queue } from '@vercel/queue'
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'
import { APP_URL } from '@/lib/app-url'
import { boardDeployment } from '@/lib/board/connection'

export const BOARD_EVENT_TOPIC = 't-board-event'
export const SPACE_REMINDER_TOPIC = 't-board-space-reminder'

export const queue = new Queue({ routing: 'follow', ...(!process.env.VERCEL_REGION && { region: 'iad1' }) })

function localQueueBroker() {
  return Boolean(
    process.env.NODE_ENV === 'development' &&
    !process.env.VERCEL_DEPLOYMENT_ID &&
    process.env.VERCEL_CLI_VERSION &&
    process.env.VERCEL_QUEUE_BASE_URL &&
    process.env.VERCEL_QUEUE_TOKEN,
  )
}

export function queuesAvailable() {
  return boardDeployment().hosted || localQueueBroker()
}

export async function sendAll(topic: string, batch: { payload: string; idempotencyKey: string }[]): Promise<void> {
  if (batch.length === 1 || localQueueBroker()) {
    await Promise.all(batch.map(({ payload, idempotencyKey }) => queue.send(topic, payload, { idempotencyKey })))
    return
  }
  const results = await queue.sendBatch(topic, batch)
  if (results.some((result) => result.status === 'failed')) throw new Error('Incomplete queue batch')
}

export function queueRoute(handle: (payload: string, attempt: number) => Promise<void>, maxAttempts: number) {
  return queue.handleCallback<string>((payload, { deliveryCount }) => handle(payload, deliveryCount), {
    visibilityTimeoutSeconds: 90,
    retry: (_error, { deliveryCount }) =>
      deliveryCount >= maxAttempts ? { acknowledge: true } : { afterSeconds: Math.min(300, 2 ** deliveryCount) },
  })
}

export function workspaceId() {
  const environment = process.env.VERCEL_TARGET_ENV || process.env.VERCEL_ENV
  const branch = environment === 'preview' ? process.env.VERCEL_GIT_COMMIT_REF || process.env.VERCEL_URL : undefined
  return createHash('sha256')
    .update(JSON.stringify([
      APP_URL,
      process.env.VERCEL_ORG_ID,
      process.env.VERCEL_PROJECT_ID,
      environment,
      branch,
      process.env.BOARD_NAME?.trim().toLowerCase(),
      process.env.BOARD_URL?.replace(/\/+$/, ''),
    ]))
    .digest('hex')
}

function keyFor(purpose: string) {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('Missing encryption key')
  return createHmac('sha256', secret).update(`t-board:${purpose}`).digest('hex')
}

export function seal(purpose: string, data: string) {
  return symmetricEncrypt({ key: keyFor(purpose), data })
}

export function unseal(purpose: string, data: string) {
  return symmetricDecrypt({ key: keyFor(purpose), data })
}

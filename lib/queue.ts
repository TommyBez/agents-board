import 'server-only'
import { createHash, createHmac } from 'node:crypto'

import { Queue } from '@vercel/queue'
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'

import { APP_URL } from '@/lib/app-url'
import { boardDeployment } from '@/lib/board/connection'

export const BOARD_EVENT_TOPIC = 't-board-event'
export const SPACE_REMINDER_TOPIC = 't-board-space-reminder'

const { VERCEL_REGION = '' } = process.env

export const queue = new Queue({ routing: 'follow', ...(!VERCEL_REGION && { region: 'iad1' }) })

const localQueueBroker = (): boolean => {
  const { VERCEL_DEPLOYMENT_ID = '', VERCEL_CLI_VERSION = '', VERCEL_QUEUE_BASE_URL = '', VERCEL_QUEUE_TOKEN = '' } = process.env
  return (
    process.env.NODE_ENV === 'development' &&
    VERCEL_DEPLOYMENT_ID === '' &&
    VERCEL_CLI_VERSION !== '' &&
    VERCEL_QUEUE_BASE_URL !== '' &&
    VERCEL_QUEUE_TOKEN !== ''
  )
}

export const queuesAvailable = () => boardDeployment().hosted || localQueueBroker()

export const sendAll = async (topic: string, batch: { payload: string; idempotencyKey: string }[]): Promise<void> => {
  if (batch.length === 1 || localQueueBroker()) {
    await Promise.all(batch.map(async ({ payload, idempotencyKey }) => await queue.send(topic, payload, { idempotencyKey })))
    return
  }
  const results = await queue.sendBatch(topic, batch)
  if (results.some((result) => result.status === 'failed')) {
    throw new Error('Incomplete queue batch')
  }
}

export const queueRoute = (handle: (payload: string, attempt: number) => Promise<void>, maxAttempts: number) =>
  queue.handleCallback<string>(
    async (payload, { deliveryCount }) => {
      await handle(payload, deliveryCount)
    },
    {
      visibilityTimeoutSeconds: 90,
      retry: (_error, { deliveryCount }) =>
        deliveryCount >= maxAttempts ? { acknowledge: true } : { afterSeconds: Math.min(300, 2 ** deliveryCount) },
    }
  )

export const workspaceId = () => {
  const { VERCEL_TARGET_ENV = '', VERCEL_GIT_COMMIT_REF = '' } = process.env
  const environment = VERCEL_TARGET_ENV || process.env.VERCEL_ENV
  const branch = environment === 'preview' ? VERCEL_GIT_COMMIT_REF || process.env.VERCEL_URL : undefined
  return createHash('sha256')
    .update(
      JSON.stringify([
        APP_URL,
        process.env.VERCEL_ORG_ID,
        process.env.VERCEL_PROJECT_ID,
        environment,
        branch,
        process.env.BOARD_NAME?.trim().toLowerCase(),
        process.env.BOARD_URL?.replace(/\/+$/u, ''),
      ])
    )
    .digest('hex')
}

const keyFor = (purpose: string) => {
  const secret = process.env.BETTER_AUTH_SECRET ?? ''
  if (!secret) {
    throw new Error('Missing encryption key')
  }
  return createHmac('sha256', secret).update(`t-board:${purpose}`).digest('hex')
}

export const seal = async (purpose: string, data: string) => await symmetricEncrypt({ key: keyFor(purpose), data })

export const unseal = async (purpose: string, data: string) => await symmetricDecrypt({ key: keyFor(purpose), data })

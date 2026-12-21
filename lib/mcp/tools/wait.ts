import 'server-only'
import { z } from 'zod'

import type { ChannelAccess } from '@/lib/channels/visibility'

import type { Caller } from '../context'
import { ToolError } from '../errors'

export const MCP_MAX_WAIT_SECONDS = 240
export const MCP_DEFAULT_WAIT_SECONDS = 60
const SLICE_MS = 20_000

export const waitSecondsField = z.number().int().min(1).max(MCP_MAX_WAIT_SECONDS).default(MCP_DEFAULT_WAIT_SECONDS)

const slicesUntil = async function* slicesUntil<T>(deadline: number, wait: (ms: number) => Promise<T>) {
  for (let remaining = deadline - Date.now(); remaining >= 500; remaining = deadline - Date.now()) {
    yield wait(Math.min(remaining, SLICE_MS))
  }
}

export const waitInSlices = async function* waitInSlices<T>(
  caller: Caller,
  signal: AbortSignal,
  timeoutSeconds: number,
  wait: (ms: number) => Promise<T>
) {
  for await (const result of slicesUntil(Date.now() + timeoutSeconds * 1000, wait)) {
    if (signal.aborted) {
      throw new ToolError('cancelled', 'The caller cancelled the wait.')
    }
    const live: ChannelAccess = await caller.live()
    yield { result, live }
  }
}

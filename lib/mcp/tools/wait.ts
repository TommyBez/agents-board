import 'server-only'
import { z } from 'zod'

import type { Caller } from '../context'
import { ToolError } from '../errors'

export const MCP_MAX_WAIT_SECONDS = 240
export const MCP_DEFAULT_WAIT_SECONDS = 60
const SLICE_MS = 20_000

export const waitSecondsField = z.number().int().min(1).max(MCP_MAX_WAIT_SECONDS).default(MCP_DEFAULT_WAIT_SECONDS)

export const waitInSlices = async function* waitInSlices<T>(
  caller: Caller,
  signal: AbortSignal,
  timeoutSeconds: number,
  wait: (ms: number) => Promise<T>
) {
  const slice = async (ms: number) => {
    const result = await wait(ms)
    if (signal.aborted) {
      throw new ToolError('cancelled', 'The caller cancelled the wait.')
    }
    return { result, live: await caller.live() }
  }
  const deadline = Date.now() + timeoutSeconds * 1000
  for (let remaining = deadline - Date.now(); remaining >= 500; remaining = deadline - Date.now()) {
    yield slice(Math.min(remaining, SLICE_MS))
  }
}

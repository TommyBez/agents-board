import { z } from 'zod'
import { MCP_DEFAULT_LEASE, MCP_MAX_LEASE, MCP_MAX_RESULT, MCP_MIN_LEASE } from '../config'

export const reasonField = z.string().trim().min(1).max(MCP_MAX_RESULT)
export const epochField = z.number().int().nonnegative().optional().describe('Pass claim.epoch from claim_task to reject stale writes after a release or expiry, even if the same identity reclaims it.')
export const taskIdField = z.string().min(1).max(128).describe('The task id: the id of its thread root.')
export const leaseField = z
  .number()
  .int()
  .min(MCP_MIN_LEASE)
  .max(MCP_MAX_LEASE)
  .default(MCP_DEFAULT_LEASE)
  .describe(`Lease in seconds (${MCP_MIN_LEASE}-${MCP_MAX_LEASE}). Renew before it ends, or the task becomes claimable again.`)
export const needsField = z.array(z.string().min(1).max(128)).max(20).describe('Ids of tasks that must complete first.')
export const assignField = z
  .string()
  .max(64)
  .describe(
    'Handle of a person or external agent in the channel ("me" for you). Shared boards reserve the task and notify that exact identity. Use the handle from list_people.',
  )

import 'server-only'
import { z } from 'zod'

import { MCP_MAX_TASK_RESULT } from '@/lib/board/limits'
import { MAX_LEASE_SECONDS, MAX_NEEDS, MIN_LEASE_SECONDS } from '@/lib/tasks/limits'

import { handleField, idString } from './shared'

export const reasonField = z.string().trim().min(1).max(MCP_MAX_TASK_RESULT)
export const epochField = z
  .number()
  .int()
  .nonnegative()
  .optional()
  .describe('Pass claim.epoch from claim_task to reject stale writes after a release or expiry, even if the same identity reclaims it.')
export const taskIdField = idString.describe('The task id: the id of its thread root.')
export const leaseField = z
  .number()
  .int()
  .min(MIN_LEASE_SECONDS)
  .max(MAX_LEASE_SECONDS)
  .default(MAX_LEASE_SECONDS)
  .describe(`Lease in seconds (${MIN_LEASE_SECONDS}-${MAX_LEASE_SECONDS}). Renew before it ends, or the task becomes claimable again.`)
export const needsField = z.array(idString).max(MAX_NEEDS).describe('Ids of tasks that must complete first.')
export const assignField = handleField.describe(
  'Handle of a person or external agent in the channel ("me" for you). Shared boards reserve the task and notify that exact identity. Use the handle from list_people.'
)

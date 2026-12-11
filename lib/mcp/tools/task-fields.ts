import { z } from 'zod'
import { MCP_DEFAULT_LEASE, MCP_MAX_LEASE, MCP_MAX_RESULT, MCP_MIN_LEASE } from '../config'

export const reasonField = z.string().trim().min(1).max(MCP_MAX_RESULT)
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
    'Handle of a person or external agent to assign it to ("me" for you). Assignment is the app\'s "assegnato" label: the app shows it, and claim_task leaves a task assigned to someone else to them.',
  )

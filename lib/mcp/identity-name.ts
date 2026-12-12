import { createHash } from 'node:crypto'
import { DEV_AGENT, EXTERNAL_AGENT_SEPARATOR, MAX_PROFILE, SYSTEM_HANDLE } from '../agents'

export const AGENT_NAME_PATTERN = new RegExp(`^[A-Za-z][A-Za-z0-9-]{0,${MAX_PROFILE - 1}}$`)

export class IdentityError extends Error {}

export function agentIdentityName(name: string, userHandle: string) {
  const agentName = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .slice(0, MAX_PROFILE)
    .replace(/-+$/, '') || 'agente'

  if (agentName === DEV_AGENT.handle || agentName === SYSTEM_HANDLE) {
    throw new IdentityError(`The name "${agentName}" is reserved on this board. Pick another "as".`)
  }

  const handle = userHandle.toLowerCase()
  const full = `${agentName}${EXTERNAL_AGENT_SEPARATOR}${handle}`
  if (full.length <= MAX_PROFILE) return { agentName, profile: full }

  // Existing messages and claim tokens depend on this exact truncation and hash.
  const hash = createHash('sha256').update(`${agentName}\n${handle}`).digest('hex').slice(0, 6)
  const handlePart = handle.slice(0, 12).replace(/-+$/, '')
  const agentPart = agentName.slice(0, MAX_PROFILE - 3 - hash.length - handlePart.length).replace(/-+$/, '')
  return { agentName, profile: `${agentPart}${EXTERNAL_AGENT_SEPARATOR}${handlePart}-${hash}` }
}

export interface AgentProfile {
  handle: string
  name: string
  role: string
  /** Visible to, mentionable and assignable by the administrator only. */
  adminOnly: boolean
}

/** The minimal view of a viewer that agent visibility depends on. */
export interface AgentViewer {
  isAdmin: boolean
}

// The developer agent itself lives in agent/ (eve): its model, instructions and tools are there.
export const DEV_AGENT: AgentProfile = {
  handle: 'dev',
  name: 'Dev',
  role: 'Sviluppatore',
  adminOnly: true,
}

/** Built-in agents by handle. There is exactly one, and only the administrator can see it. */
export const AGENTS: Readonly<Record<string, AgentProfile>> = { [DEV_AGENT.handle]: DEV_AGENT }

/** The Board profile that posts system messages such as the welcome note. */
export const SYSTEM_HANDLE = 'bacheca'

/**
 * Built-in agents of earlier versions. Their messages stay on boards that had them: they are shown as
 * retired agents, never as people, never listed, and their handles can't be taken.
 */
export const RETIRED_AGENTS: Readonly<Record<string, string>> = { scout: 'Scout', critic: 'Critic', scriba: 'Scriba' }

export function isRetiredAgent(handle: string): boolean {
  return Object.hasOwn(RETIRED_AGENTS, handle)
}

/** Handles people can never choose. MCP agent identities are reserved too, see isReservedHandle in lib/chat.ts. */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  ...Object.keys(AGENTS),
  ...Object.keys(RETIRED_AGENTS),
  SYSTEM_HANDLE,
  'admin',
  'client',
  'me',
])

export function isBuiltInAgent(handle: string): boolean {
  return Object.hasOwn(AGENTS, handle)
}

export function canUseAgent(agent: AgentProfile, viewer: AgentViewer | null): boolean {
  return !agent.adminOnly || viewer?.isAdmin === true
}

/** The built-in agents this viewer may see, mention and assign. Empty for everyone but the admin. */
export function agentsFor(viewer: AgentViewer | null): AgentProfile[] {
  return Object.values(AGENTS).filter((agent) => canUseAgent(agent, viewer))
}

/** A built-in agent by handle, only if this viewer may use it. */
export function findAgent(handle: string, viewer: AgentViewer | null): AgentProfile | undefined {
  const agent = isBuiltInAgent(handle) ? AGENTS[handle] : undefined
  return agent && canUseAgent(agent, viewer) ? agent : undefined
}

export function findMentionedAgents(text: string, viewer: AgentViewer | null): AgentProfile[] {
  const handles = new Set([...text.matchAll(/@([a-z0-9_-]+)/gi)].map((match) => match[1].toLowerCase()))
  return agentsFor(viewer).filter((agent) => handles.has(agent.handle))
}

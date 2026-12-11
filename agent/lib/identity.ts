// Pure checks behind the developer agent's "administrator only" rule. No I/O here, so the
// node:test suite next to this file can exercise every branch.

/** The Board profile the agent writes as, and the handle people mention. */
export const DEV_PROFILE = 'dev'
/** The label the app stores a task's assignee in. */
export const ASSIGNEE_LABEL = 'assegnato'
/** The authenticator of sessions handed off by agent/channels/bacheca.ts after it verified the author. */
export const HANDOFF_AUTHENTICATOR = 'bacheca'

/** Who wrote a Board message, as the board verified it. */
export interface BoardAuthor {
  readonly principal: string
  readonly profile: string | null
}

/** The fields of a caller this module reads: eve's SessionAuthContext has them. */
export interface CallerLike {
  readonly authenticator: string
  readonly principalId: string
  readonly attributes: Readonly<Record<string, string | readonly string[]>>
}

/** Who may make the agent act right now, read fresh from the database and the board. */
export interface AdminFacts {
  /** The administrator's handle, or null when there is no onboarded, verified, unbanned admin. */
  readonly adminHandle: string | null
  /** The principal the app writes to the board with: the deployment, or the local board's user. */
  readonly appPrincipal: string | null
  /** True only on a local development server, where eve's localDev() caller is the developer. */
  readonly localDevelopment: boolean
}

function same(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === 'string' && typeof b === 'string' && a.length > 0 && a.toLowerCase() === b.toLowerCase()
}

function attribute(caller: CallerLike, key: string): string | undefined {
  const value = caller.attributes[key]
  return typeof value === 'string' ? value : undefined
}

/** The Board actor ID the app writes the administrator's messages as. */
export function adminActorId(facts: AdminFacts): string | null {
  return facts.adminHandle && facts.appPrincipal ? `${facts.appPrincipal}+${facts.adminHandle}` : null
}

/**
 * True when the app wrote this message as the administrator's profile. Every person writes through the
 * app's own principal with their handle as the profile, and the app only ever writes as the signed-in
 * person's handle, so principal + profile is the administrator. MCP agent identities and other people
 * have other profiles; synced platform users, other projects and previews have other principals.
 */
export function isAdminAuthor(author: BoardAuthor, facts: AdminFacts): boolean {
  return same(author.principal, facts.appPrincipal) && same(author.profile, facts.adminHandle)
}

/** True when the actor ID (`principal+profile`) is the administrator's. */
export function isAdminActor(actor: string, facts: AdminFacts): boolean {
  return same(actor, adminActorId(facts))
}

/** True when the agent itself wrote this message. */
export function isDevAuthor(author: BoardAuthor, facts: AdminFacts): boolean {
  return same(author.principal, facts.appPrincipal) && same(author.profile, DEV_PROFILE)
}

/**
 * True when the text mentions the agent: `@dev` as people type it, or a mention the board settled to the
 * agent's actor (`@[<principal>+dev]`). `@developer`, `@dev-ops`, `foo@dev` and `@x/dev` don't count.
 */
export function mentionsDev(text: string): boolean {
  const withoutCode = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ')
  return /(^|[^\w@/.-])@dev(?![\w/-])/i.test(withoutCode) || /@\[[^\]]*\+dev\]/i.test(withoutCode)
}

/**
 * Whether the caller of a turn or tool call may make the agent act. This is the code-enforced gate:
 * the turn.started hook cancels every other turn, and the agent-wide approval policy denies every
 * other tool call, whatever the model was told.
 */
export function isAdminCaller(caller: CallerLike | null | undefined, facts: AdminFacts): boolean {
  if (!caller || !facts.adminHandle) return false
  switch (caller.authenticator) {
    // Handed off by our own route after it read the message from the board and checked its author.
    case HANDOFF_AUTHENTICATOR:
      return attribute(caller, 'role') === 'admin' && same(attribute(caller, 'handle'), facts.adminHandle) && isAdminActor(caller.principalId, facts)
    // A board watch woke the agent (only the administrator can create one): the post must be theirs,
    // or a check-in the agent scheduled for itself.
    case 'board-watcher': {
      const author = { principal: attribute(caller, 'principal') ?? '', profile: attribute(caller, 'profile') ?? null }
      if (isAdminAuthor(author, facts)) return true
      return isDevAuthor(author, facts) && attribute(caller, 'self_schedule') === 'true'
    }
    // eve's localDev(): only a development server on the developer's own machine authenticates it.
    case 'local-dev':
      return facts.localDevelopment
    default:
      return false
  }
}

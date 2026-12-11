// Pure checks behind the developer agent's "administrator only" rule. No I/O here, so the
// node:test suite next to this file can exercise every branch.
// No imports, so node:test runs it as is: DEV_PROFILE is lib/dev-agent/authority.ts's (the test checks).

/** The Board profile the agent writes and claims as. */
export const DEV_PROFILE = 'dev'

/** The authenticator of sessions handed off by agent/lib/handoff.ts after it consumed a dispatch record. */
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
  /** The administrator's user ID (isAdministrator in lib/admin.ts), or null when there is none with a handle. */
  readonly adminUserId: string | null
  /** Their handle (their Board profile). */
  readonly adminHandle: string | null
  /** The principal the app writes to the board with: the deployment, or the local board's user. */
  readonly appPrincipal: string | null
}

function same(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === 'string' && typeof b === 'string' && a.length > 0 && a.toLowerCase() === b.toLowerCase()
}

export function attribute(caller: CallerLike | null | undefined, key: string): string | undefined {
  const value = caller?.attributes[key]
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
export function isAdminActor(actor: string | null | undefined, facts: AdminFacts): boolean {
  return same(actor, adminActorId(facts))
}

/** True when the agent itself wrote this message. */
export function isDevAuthor(author: BoardAuthor, facts: AdminFacts): boolean {
  return same(author.principal, facts.appPrincipal) && same(author.profile, DEV_PROFILE)
}

/**
 * Whether the caller of a turn or tool call may make the agent act. This is the code-enforced gate:
 * the turn.started hook cancels every other turn, and the agent-wide approval policy denies every
 * other tool call, whatever the model was told. The only caller is the one agent/lib/handoff.ts
 * builds after it consumed a dispatch record the web app wrote for the administrator: no board
 * watch, no local developer, no other authenticator.
 */
export function isAdminCaller(caller: CallerLike | null | undefined, facts: AdminFacts): boolean {
  if (!caller || !facts.adminHandle || !facts.adminUserId) return false
  if (caller.authenticator !== HANDOFF_AUTHENTICATOR) return false
  return (
    attribute(caller, 'role') === 'admin' &&
    same(attribute(caller, 'handle'), facts.adminHandle) &&
    same(attribute(caller, 'userId'), facts.adminUserId) &&
    isAdminActor(caller.principalId, facts)
  )
}

/** The thread a handed-off caller was authorized for: tools and hooks act only there. */
export function authorizedThread(caller: CallerLike | null | undefined): string | null {
  return attribute(caller, 'thread') ?? null
}

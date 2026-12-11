// What the Board needs to know about the names people and agents write under. The pure helpers
// (handle grammar) load anywhere; only ensureBoardActor talks to the Board, and loads it on demand.
import { RESERVED_HANDLES } from './agents'

/**
 * A Board profile name that Board's mention parser also reads whole: a letter first, then up to 31
 * letters, digits and hyphens, ending with a letter or digit. Board's profile rule alone allows a
 * trailing hyphen, but `@anna-` is parsed as `@anna`, so such a name could never be mentioned.
 * (node_modules/@vercel/board: profile names in actors-*.mjs, NAME in mentions-*.mjs.)
 */
export function isMentionableHandle(handle: string): boolean {
  return /^[a-z](?:[a-z0-9-]{0,30}[a-z0-9])?$/i.test(handle)
}

/**
 * The handle rule for people: 2 to 24 lowercase letters, digits and hyphens, a letter first, no
 * trailing hyphen and no "--" (kept for MCP agent identities), and not a built-in or system name.
 * MCP agent identities taken in the database are checked separately (isClaimableHandle in lib/chat.ts).
 */
export function isValidPersonHandle(handle: string): boolean {
  return /^[a-z][a-z0-9-]{1,23}$/.test(handle) && !handle.includes('--') && isMentionableHandle(handle) && !RESERVED_HANDLES.has(handle)
}

export const PERSON_HANDLE_RULES = 'Da 2 a 24 caratteri: lettere minuscole, numeri e trattini; inizia con una lettera e non finisce con un trattino.'

/** A profile that lets its person act on the Board: a handle, first and last name. */
export function isCompleteProfile(row: { handle: string | null; firstName: string | null; lastName: string | null } | null | undefined): boolean {
  return Boolean(row?.handle && row.firstName?.trim() && row.lastName?.trim())
}

// The channel whose latest message carries the no-op label write below. The seed creates it.
const ANCHOR_CHANNEL = 'generale'
// Never set by anything: unsetting it changes no message.
const NEVER_SET_LABEL = 'bacheca-actor-seen'

/**
 * Makes the Board know the actor `profileName` writes as, so `@profileName` resolves before its
 * first message. Board has no call that only registers an actor: it records one (`actor.seen`) with
 * its first write, and reads (`me()`, `actors()`) record nothing. The least intrusive write is a label
 * change that unsets a label no message has, on the latest message of #generale: it appends one
 * `labels.changed` event that changes no message (same labels, same revision) and posts nothing.
 * Nothing is written when the Board already knows the actor (with this avatar, when one is given).
 */
export async function ensureBoardActor(profileName: string, opts: { avatar?: string } = {}): Promise<void> {
  const [{ team }, { ensureSeeded }] = await Promise.all([import('./board'), import('./seed')])
  const as = opts.avatar ? team.as({ name: profileName, avatar: opts.avatar }) : team.as(profileName)
  const me = await as.me()
  const [known] = await team.actors({ id: [me.actor] })
  if (known && (opts.avatar === undefined || known.avatar === opts.avatar)) return

  await ensureSeeded()
  const { messages } = await team.channel(ANCHOR_CHANNEL).messages({ limit: 20 })
  const anchor = [...messages].reverse().find((message) => !message.deleted && !message.task)
  if (!anchor) throw new Error(`no message in #${ANCHOR_CHANNEL} to introduce ${profileName} with`)
  await as.label(anchor.id, { unset: [NEVER_SET_LABEL] })
}

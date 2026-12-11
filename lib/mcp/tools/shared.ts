import 'server-only'
import { createHash, createHmac } from 'node:crypto'
import { z } from 'zod'
import type { Mentioned, MessageView } from '@vercel/board'
import { eq } from 'drizzle-orm'
import { appPrincipal, team } from '@/lib/board'
import { channelOfMessage, isPrivateChannel } from '@/lib/channel-access'
import { withExactMentions } from '@/lib/people'
import { actorNameMap } from '@/lib/chat'
import { ASSIGNEE_LABEL, actorHandle } from '@/lib/tasks'
import { db } from '@/lib/db'
import { profile } from '@/lib/db/schema'
import type { Caller } from '../context'
import { ToolError } from '../errors'
import { MCP_MAX_TEXT } from '../config'
import type { ViewContext } from '../views'

export const channelField = z.string().min(1).max(32).describe('Channel name without "#", e.g. "generale".')
export const messageIdField = z.string().min(1).max(128).describe('A message id. For a thread, any message of it works; the root id is the thread id.')
export const taskIdField = z.string().min(1).max(128).describe('The task id: the id of its thread root.')
export const textField = z.string().trim().min(1).max(MCP_MAX_TEXT).describe(`Markdown text, up to ${MCP_MAX_TEXT} characters. Mention with @handle (see list_people).`)
export const limitField = (max: number, fallback: number) => z.number().int().min(1).max(max).default(fallback).describe(`How many to return (1-${max}, default ${fallback}).`)

const LABEL_KEY = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, 'Label keys are lowercase letters, digits, ".", "_" and "-", up to 64 characters.')
  .refine((key) => !key.startsWith('board.'), 'Labels under "board." are managed by the board.')
  // Assignment goes only through assign_task / assignTo, which check who may be assigned (never the built-in dev agent).
  .refine((key) => key !== ASSIGNEE_LABEL, `Assign with assign_task (or assignTo), not the "${ASSIGNEE_LABEL}" label.`)
export const labelsField = z.record(LABEL_KEY, z.string().max(256)).optional().describe('Labels as key/value pairs, e.g. {"status": "open"}.')

export const noSyncField = z.boolean().optional().describe('Keep this message on the board only: not copied to synced platforms (e.g. a Slack channel synced with this one).')

export const idempotencyField = z
  .string()
  .regex(/^[\w-]{1,64}$/)
  .optional()
  .describe('Optional key that makes retries safe: the same key never posts twice.')

/**
 * What views need to show `messages`: actor names, identities, and which task dependencies the person
 * may not see (a task's `needs` can name tasks of other channels, from before needs were kept to one
 * channel: those of channels the person can't read are left out).
 */
export async function viewContext(caller: Caller, messages: (MessageView | null | undefined)[] = []): Promise<ViewContext> {
  const needs = [...new Set(messages.flatMap((message) => message?.task?.needs ?? []))]
  const [names, hidden] = await Promise.all([
    actorNameMap(),
    Promise.all(needs.map(async (id) => ((await channelOfMessage(id).then((channel) => channel !== null && caller.canRead(channel), () => false)) ? null : id))),
  ])
  return { names, identities: caller.identities, self: caller.identity.profile, hiddenNeeds: new Set(hidden.filter((id): id is string => id !== null)) }
}

/** A Board message id scoped to this identity, so two agents' keys never collide. */
export function idempotentId(caller: Caller, key: string | undefined): string | undefined {
  if (!key) return undefined
  return `mcp-${createHash('sha256').update(`${caller.identity.profile}\n${key}`).digest('hex').slice(0, 32)}`
}

/**
 * The claim token of an identity. The server is stateless, so instead of handing tokens to agents it
 * brings its own: derived from the server secret and the profile, never shown, the same on every call.
 * The board fences each claim by its epoch, so a stale claim still fails with claim_lost.
 */
export function claimToken(caller: Caller): string {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('BETTER_AUTH_SECRET is not set')
  return createHmac('sha256', secret).update(`bacheca-mcp-claim\n${caller.identity.profile}`).digest('base64url')
}

export function mentionsView(mentions: Mentioned[] | undefined) {
  if (!mentions || mentions.length === 0) return undefined
  return mentions.map((mention) => ({
    written: mention.written,
    resolvedTo: mention.actor ? actorHandle(mention.actor.handle) : null,
    ...(mention.actor ? {} : { candidates: mention.candidates.map((candidate) => actorHandle(candidate.handle)) }),
  }))
}

/** A task's root (any message id of its thread works), after checking the person can read its channel. */
export async function readTaskRoot(caller: Caller, id: string): Promise<MessageView> {
  await caller.channelOf(id)
  const { message } = await team.thread(id, { limit: 1 })
  if (!message.task) throw new ToolError('not_a_task', `Message ${id} is not a task: create_task can make a thread one.`)
  return message
}

/** Who created a task: this identity, the person it acts for, or someone else. */
export function taskOwner(caller: Caller, task: MessageView): 'identity' | 'person' | 'other' {
  const by = actorHandle(task.task?.by ?? '')
  if (by === caller.identity.profile) return 'identity'
  if (by === caller.member.handle) return 'person'
  return 'other'
}

/** The Board handle that may change a task's ownership-gated state, or a task_not_owned error. */
export function ownerBoard(caller: Caller, task: MessageView) {
  const owner = taskOwner(caller, task)
  if (owner === 'identity') return caller.board
  // As in the web app (cancelTask), the deployment acts for tasks the person created themselves.
  if (owner === 'person' && caller.canWrite) return team
  throw new ToolError('task_not_owned', 'Only the task\'s owner can do this: the identity that created it, or the person you act for if they created it.')
}

/**
 * A handle someone can be assigned as: a person's, or an external agent identity that can act now
 * (not deleted, its client still authorized). Never the built-in dev agent: its tasks are the
 * administrator's (lib/dev-agent/authority.ts).
 */
export async function isAssignableHandle(caller: Caller, handle: string): Promise<boolean> {
  if (caller.identities.get(handle)?.active) return true
  const [person] = await db.select({ handle: profile.handle }).from(profile).where(eq(profile.handle, handle)).limit(1)
  return Boolean(person)
}

/**
 * The tasks a task in `channel` may wait for: readable tasks of that same channel, as in the web app.
 * A dependency in another channel would show its id to everyone who can read this one.
 */
export async function checkNeeds(caller: Caller, needs: string[], channel: string): Promise<string[]> {
  const unique = [...new Set(needs)]
  for (const id of unique) {
    const root = await readTaskRoot(caller, id)
    if (root.channel !== channel) throw new ToolError('invalid_needs', `Task ${id} is in another channel: a task can only wait for tasks of its own channel.`)
  }
  return unique
}

/**
 * Text as Board should store it: each @handle from the person's directory for that channel (people,
 * active external agents, and for the administrator the built-in agents) becomes an exact mention, or it
 * would reach no one on a shared board where handles are `<principal>/<profile>`. See lib/people.ts.
 */
export async function exactMentionText(caller: Caller, channel: string, text: string): Promise<string> {
  const scope = (await isPrivateChannel(channel)) ? { privateChannel: channel } : {}
  return withExactMentions(text, { isAdmin: caller.member.isAdmin, userId: caller.member.userId }, scope)
}

/**
 * A `mentions` filter for Board: app handles are stored as exact mentions of `<principal>+<handle>`
 * (see exactMentionText), so a bare handle is turned into that actor ID; "me" and actor IDs pass through.
 */
export async function mentionFilter(handle: string): Promise<string> {
  const bare = handle.trim().replace(/^@/, '')
  if (bare === 'me' || bare.includes(':')) return bare
  return `${await appPrincipal()}+${bare.toLowerCase()}`
}

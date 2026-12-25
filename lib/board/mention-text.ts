import { findBlocks, mentionedActors } from '@vercel/board/schemas'

import { normalizeHandle } from '../accounts/handles'
import { DEV_PROFILE, isDevActorId } from '../agents'
import { MentionError } from '../mentions'
import type { WorkspaceActor } from '../types'
import { actorHandle, profileActor } from './connection'

const NAME = '[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?'
const BARE = new RegExp(`(?<![\\w@.-])@(?<handle>${NAME}(?:/${NAME})?)(?!:\\S|[A-Za-z0-9_/-]|\\.(?=[A-Za-z0-9]))`, 'gu')
const EXACT = /(?<![\w@.-])@\[(?<actor>[^\]\s]+)\]/gu
const blank = (match: string) => ' '.repeat(match.length)

const proseOnly = (text: string): string => {
  let prose = text.replaceAll(/```[\s\S]*?```/gu, blank).replaceAll(/`[^`\n]*`/gu, blank)
  for (const { start, end } of findBlocks(text)) {
    prose = prose.slice(0, start) + ' '.repeat(end - start) + prose.slice(end)
  }
  return prose
}

export const mentionsDev = (text: string): boolean => {
  const prose = proseOnly(text)
  return (
    [...prose.matchAll(EXACT)].some(([, actor]) => isDevActorId(actor)) ||
    [...prose.replaceAll(EXACT, blank).matchAll(BARE)].some(([, handle]) => handle.toLowerCase() === DEV_PROFILE)
  )
}

const replaceMentions = (text: string, matches: Iterable<RegExpExecArray>, replace: (value: string) => string | null): string => {
  let out = text
  for (const { 0: mention, 1: value, index } of [...matches].toReversed()) {
    out = out.slice(0, index) + (replace(value) ?? mention) + out.slice(index + mention.length)
  }
  return out
}

export const toExactMentions = (text: string, actorIdFor: (handle: string) => string | null): string =>
  replaceMentions(text, proseOnly(text).replaceAll(EXACT, blank).matchAll(BARE), (handle) => {
    const id = handle.includes('/') ? null : actorIdFor(handle.toLowerCase())
    return id === null ? null : `@[${id}]`
  })

const agentNamed = (recipients: readonly WorkspaceActor[], name: string) => {
  const agents = recipients.filter((agent) => agent.via !== undefined && agent.name.toLowerCase() === name)
  return agents.length === 1 ? agents[0] : undefined
}

export const resolveMentions = (
  text: string,
  recipients: readonly WorkspaceActor[],
  principal: string,
  { to, closed = false }: { to?: string; closed?: boolean } = {}
): string => {
  const handles = new Map(recipients.map((recipient) => [recipient.handle, recipient]))
  const reach = (recipient: WorkspaceActor | undefined) =>
    recipient && (!closed || recipient.canWrite === true) ? profileActor(principal, recipient.handle) : null
  const resolved = toExactMentions(text, (handle) => {
    const actor = reach(handles.get(handle) ?? (closed ? agentNamed(recipients, handle) : undefined))
    if (actor === null && closed) {
      throw new MentionError('recipient')
    }
    return actor
  })
  if (to === undefined) {
    return resolved
  }
  const actor = reach(handles.get(normalizeHandle(to)))
  if (actor === null) {
    throw new MentionError('recipient')
  }
  return mentionedActors(resolved).includes(actor) ? resolved : `@[${actor}] ${resolved}`
}

export const mentionsAsHandles = (text: string, names?: ReadonlyMap<string, string>): string =>
  replaceMentions(text, proseOnly(text).matchAll(EXACT), (id) => `@${names?.get(id) ?? actorHandle(id)}`)

import { findBlocks, mentionedActors } from '@vercel/board/schemas'

import { normalizeHandle } from '../accounts/handles'
import { MentionError } from '../mentions'
import type { WorkspaceActor } from '../types'
import { actorHandle, namesProfile, profileActor } from './connection'

const NAME = '[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?'
const BARE = new RegExp(`(?<![\\w@.-])@(?<handle>${NAME}(?:/${NAME})?)(?!:\\S|[A-Za-z0-9_/-]|\\.(?=[A-Za-z0-9]))`, 'gu')
const EXACT = /(?<![\w@.-])@\[(?<actor>[^\]\s]+)\]/gu
const blank = (match: string) => ' '.repeat(match.length)

const proseOnly = (text: string): string => {
  let prose = text.replaceAll(/```[\s\S]*?```/gu, blank).replaceAll(/`[^`\n]*`/gu, blank)
  if (text.includes('json#')) {
    for (const { start, end } of findBlocks(text)) {
      prose = prose.slice(0, start) + ' '.repeat(end - start) + prose.slice(end)
    }
  }
  return prose
}

export const mentionsProfile = (text: string, profile: string): boolean => {
  const prose = proseOnly(text)
  for (const match of prose.matchAll(EXACT)) {
    if (namesProfile(match[1], profile)) {
      return true
    }
  }
  for (const match of prose.replaceAll(EXACT, blank).matchAll(BARE)) {
    if (match[1].toLowerCase() === profile) {
      return true
    }
  }
  return false
}

const replaceMentions = (text: string, matches: Iterable<RegExpExecArray>, replace: (value: string) => string | null): string => {
  let out = ''
  let at = 0
  for (const match of matches) {
    const value = replace(match[1])
    if (value === null) {
      continue
    }
    out += text.slice(at, match.index) + value
    at = match.index + match[0].length
  }
  return out + text.slice(at)
}

export const toExactMentions = (text: string, actorIdFor: (handle: string) => string | null): string => {
  const prose = proseOnly(text).replaceAll(EXACT, blank)
  return replaceMentions(text, prose.matchAll(BARE), (handle) => {
    const id = handle.includes('/') ? null : actorIdFor(handle.toLowerCase())
    return id === null ? null : `@[${id}]`
  })
}

const agentNames = (recipients: readonly WorkspaceActor[]): Map<string, WorkspaceActor | null> => {
  const named = new Map<string, WorkspaceActor | null>()
  for (const agent of recipients) {
    if (agent.via === undefined) {
      continue
    }
    const name = agent.name.toLowerCase()
    named.set(name, named.has(name) ? null : agent)
  }
  return named
}

export const resolveMentions = (
  text: string,
  recipients: readonly WorkspaceActor[],
  principal: string,
  { to, closed = false }: { to?: string; closed?: boolean } = {}
): string => {
  const handles = new Map(recipients.map((recipient) => [recipient.handle, recipient]))
  const names = closed ? agentNames(recipients) : undefined
  const reach = (handle: string) => {
    const recipient = handles.get(handle) ?? names?.get(handle)
    return recipient && (!closed || recipient.canWrite === true) ? profileActor(principal, recipient.handle) : null
  }
  const resolved = toExactMentions(text, (handle) => {
    const actor = reach(handle)
    if (actor === null && closed) {
      throw new MentionError('recipient')
    }
    return actor
  })
  if (to === undefined) {
    return resolved
  }
  const recipient = handles.get(normalizeHandle(to))
  const actor = recipient ? reach(recipient.handle) : null
  if (actor === null) {
    throw new MentionError('recipient')
  }
  return mentionedActors(resolved).includes(actor) ? resolved : `@[${actor}] ${resolved}`
}

export const mentionsAsHandles = (text: string, names?: ReadonlyMap<string, string>): string => {
  if (!text.includes('@[')) {
    return text
  }
  return replaceMentions(text, proseOnly(text).matchAll(EXACT), (id) => `@${names?.get(id) ?? actorHandle(id)}`)
}

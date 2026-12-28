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

export const resolveMentions = (
  text: string,
  recipients: readonly WorkspaceActor[],
  principal: string,
  { to }: { to?: string } = {}
): string => {
  const handles = new Set(recipients.map(({ handle }) => handle))
  const reach = (handle: string) => (handles.has(handle) ? profileActor(principal, handle) : null)
  const resolved = toExactMentions(text, reach)
  if (to === undefined) {
    return resolved
  }
  const actor = reach(normalizeHandle(to))
  if (actor === null) {
    throw new MentionError()
  }
  return mentionedActors(resolved).includes(actor) ? resolved : `@[${actor}] ${resolved}`
}

export const mentionsAsHandles = (text: string, names?: ReadonlyMap<string, string>): string => {
  if (!text.includes('@[')) {
    return text
  }
  return replaceMentions(text, proseOnly(text).matchAll(EXACT), (id) => `@${names?.get(id) ?? actorHandle(id)}`)
}

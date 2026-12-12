// Eve imports this module by relative path: no 'server-only', no '@/' alias.
import { findBlocks } from '@vercel/board/schemas'
import { actorHandle, namesProfile } from './connection'

// Board matches bare handles in full, including a possible principal prefix.
// Its mention parser is private. Keep offsets intact so code and structured data round-trip unchanged.
const NAME = '[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?'
const BARE = new RegExp(`(?<![\\w@.-])@(${NAME}(?:/${NAME})?)(?!:\\S|[a-z0-9_/-]|\\.(?=[a-z0-9]))`, 'gi')
const EXACT = /(?<![\w@.-])@\[([^\]\s]+)\]/g
const blank = (match: string) => ' '.repeat(match.length)

function proseOnly(text: string): string {
  let prose = text.replace(/```[\s\S]*?```/g, blank).replace(/`[^`\n]*`/g, blank)
  if (text.includes('json#')) {
    for (const { start, end } of findBlocks(text)) {
      prose = prose.slice(0, start) + ' '.repeat(end - start) + prose.slice(end)
    }
  }
  return prose
}

export function mentionsProfile(text: string, profile: string): boolean {
  const prose = proseOnly(text)
  for (const match of prose.matchAll(EXACT)) {
    if (namesProfile(match[1], profile)) return true
  }
  for (const match of prose.replace(EXACT, blank).matchAll(BARE)) {
    if (match[1].toLowerCase() === profile) return true
  }
  return false
}

function replaceMentions(text: string, matches: Iterable<RegExpExecArray>, replace: (value: string) => string | null): string {
  let out = ''
  let at = 0
  for (const match of matches) {
    const value = replace(match[1])
    if (!value) continue
    out += text.slice(at, match.index) + value
    at = match.index + match[0].length
  }
  return out + text.slice(at)
}

export function toExactMentions(text: string, actorIdFor: (handle: string) => string | null): string {
  const prose = proseOnly(text).replace(EXACT, blank)
  return replaceMentions(text, prose.matchAll(BARE), (handle) => {
    const id = handle.includes('/') ? null : actorIdFor(handle.toLowerCase())
    return id ? `@[${id}]` : null
  })
}

export function mentionsAsHandles(text: string, names?: ReadonlyMap<string, string>): string {
  if (!text.includes('@[')) return text
  return replaceMentions(text, proseOnly(text).matchAll(EXACT), (id) => `@${names?.get(id) ?? actorHandle(id)}`)
}

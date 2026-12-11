// Pure helpers for @mention autocomplete. No server or React imports, so the client and node:test can load it.

export type MentionKind = 'person' | 'agent' | 'external-agent'

/** Someone who can be @mentioned: `handle` is what gets inserted, `name` what is shown. */
export interface MentionCandidate {
  handle: string
  name: string
  kind: MentionKind
  /** Built-in agents: their role, e.g. "Sviluppatore". */
  role?: string
  /** External agents: the handle of the person they act for, shown as "<name> via @<via>". */
  via?: string
}

/** GET /api/people */
export interface PeopleResponse {
  people: MentionCandidate[]
  agents: MentionCandidate[]
}

export const MAX_MENTION_SUGGESTIONS = 8

/** Lowercase without diacritics, so "Inès" matches "ines". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * How well a candidate matches what was typed after "@": 0 hides it, higher ranks first.
 * Handle prefix beats a name-word prefix, which beats a substring anywhere.
 */
export function mentionScore(candidate: MentionCandidate, query: string): number {
  const q = foldText(query.trim())
  if (!q) return 1
  const handle = foldText(candidate.handle)
  const name = foldText(candidate.name)
  if (handle === q) return 100
  if (handle.startsWith(q)) return 80
  if (name.startsWith(q)) return 70
  if (name.split(/[\s.'-]+/).some((word) => word.startsWith(q))) return 60
  if (handle.includes(q)) return 40
  if (name.includes(q)) return 30
  return 0
}

/** Candidates for a query, best first; ties keep agents first, then alphabetical by name. */
export function rankMentions(candidates: readonly MentionCandidate[], query: string, limit = MAX_MENTION_SUGGESTIONS): MentionCandidate[] {
  return candidates
    .map((candidate, index) => ({ candidate, index, score: mentionScore(candidate, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.candidate)
}

/**
 * The trigger menu's filter for composed items: the item's label is the handle and its first keyword the
 * display name. The menu runs it synchronously against the current query, so the highlighted item always
 * matches what is typed now, never an earlier query.
 */
export function mentionItemScore(item: { label: string; keywords?: readonly string[] }, query: string): number {
  return mentionScore({ handle: item.label, name: item.keywords?.[0] ?? item.label, kind: 'person' }, query)
}

/** Answers after which the cached directory must not be offered any more: signed out, not onboarded, no access. */
export const DIRECTORY_DENIED_STATUSES: ReadonlySet<number> = new Set([401, 403, 404])

/**
 * One list from the API answer: agents first, then people; the viewer and duplicate handles left out.
 * Empty once the last request was denied (`errorStatus` 401/403/404), even if an older answer is cached.
 */
export function mentionCandidates(data: PeopleResponse | undefined, viewer: string | null, errorStatus?: number): MentionCandidate[] {
  if (!data || (errorStatus !== undefined && DIRECTORY_DENIED_STATUSES.has(errorStatus))) return []
  const seen = new Set<string>(viewer ? [viewer] : [])
  const byName = (a: MentionCandidate, b: MentionCandidate) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' })
  const result: MentionCandidate[] = []
  for (const candidate of [...[...data.agents].sort(byName), ...[...data.people].sort(byName)]) {
    if (seen.has(candidate.handle)) continue
    seen.add(candidate.handle)
    result.push(candidate)
  }
  return result
}

/** Display name for a person: "First Last" when both are set, else whatever is set, else the handle. */
export function personName(handle: string, firstName: string | null, lastName: string | null): string {
  return [firstName?.trim(), lastName?.trim()].filter(Boolean).join(' ') || handle
}

/** "<name> via @<person>" for an external agent, "@handle" for anyone else: how pickers name an actor. */
export function actorLabel(actor: { handle: string; name?: string; via?: string }): string {
  return actor.via ? `${actor.name ?? actor.handle} via @${actor.via}` : `@${actor.handle}`
}

/** The composer's note after a send whose @handles Board didn't turn into mentions. Null when all resolved. */
export function unresolvedMentionsNotice(handles: readonly string[] | undefined): string | null {
  const list = [...new Set((handles ?? []).map((handle) => handle.replace(/^@/, '')).filter(Boolean))]
  if (!list.length) return null
  const names = list.map((handle) => `@${handle}`).join(', ')
  return list.length === 1
    ? `Inviato, ma ${names} non corrisponde a nessuno: resta testo e non riceve notifiche.`
    : `Inviato, ma ${names} non corrispondono a nessuno: restano testo e non ricevono notifiche.`
}

// Board's mention grammar (node_modules/@vercel/board/dist/mentions-*.mjs): code never holds mentions,
// `@[actor-id]` is exact, and a bare `@name` names only an actor whose handle is `name` in full.
const FENCED_CODE = /```[\s\S]*?```/g
const INLINE_CODE = /`[^`\n]*`/g
const MENTION_NAME = '[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?'
const BARE_MENTION = new RegExp(`(?<![\\w@.-])@(${MENTION_NAME}(?:/${MENTION_NAME})?)(?!:\\S|[a-z0-9_/-]|\\.(?=[a-z0-9]))`, 'gi')
const EXACT_MENTION = /(?<![\w@.-])@\[([^\]\s]+)\]/g

/**
 * Rewrites each bare `@handle` in prose that `actorIdFor` knows into Board's exact `@[actor-id]`.
 * Needed because on a shared board (Vercel, or `board serve`) every app profile's Board handle is
 * `<principal-name>/<profile>`, and Board resolves a bare `@profile` only against handles in full:
 * `@maria` would otherwise reach no one. Code spans, exact mentions and unknown handles are left as written.
 */
export function toExactMentions(text: string, actorIdFor: (handle: string) => string | null): string {
  const blank = (match: string) => ' '.repeat(match.length)
  const prose = text.replace(FENCED_CODE, blank).replace(INLINE_CODE, blank).replace(EXACT_MENTION, blank)
  let out = ''
  let at = 0
  for (const match of prose.matchAll(BARE_MENTION)) {
    const handle = match[1].toLowerCase()
    const id = handle.includes('/') ? null : actorIdFor(handle)
    if (!id) continue
    out += `${text.slice(at, match.index)}@[${id}]`
    at = match.index + match[0].length
  }
  return out + text.slice(at)
}

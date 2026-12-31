import { MIN_SEARCH_TEXT } from '../board/limits'

export type SearchMode = 'all' | 'people' | 'channels'

export interface ParsedSearchQuery {
  mode: SearchMode
  text: string
  filter: string
  searchesMessages: boolean
}

const modeOf = (text: string): SearchMode => {
  if (text.startsWith('@')) {
    return 'people'
  }
  if (text.startsWith('#')) {
    return 'channels'
  }
  return 'all'
}

export const parseSearchQuery = (query: string): ParsedSearchQuery => {
  const text = query.trim()
  const mode = modeOf(text)
  const filter = (mode === 'all' ? text : text.slice(1)).trim().toLocaleLowerCase('en-GB')
  return { mode, text, filter, searchesMessages: mode === 'all' && text.length >= MIN_SEARCH_TEXT }
}

export const searchPlaceholder = (scope: string): string => (scope ? `Search in #${scope}…` : 'Search messages, channels, people…')

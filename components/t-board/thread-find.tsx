'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { MAX_SEARCH_TEXT } from '@/lib/board/limits'
import type { ThreadData } from '@/lib/workspace'

export function useThreadFind(data: ThreadData | null | undefined, initial?: string) {
  const [query, setQuery] = useState(initial ?? null)
  const [position, setPosition] = useState(0)
  const term = query?.trim() || ''
  const matches = useMemo(() => {
    if (!term || !data) return []
    const needle = term.toLocaleLowerCase('it')
    return [data.root, ...data.replies].filter((message) => message.text.toLocaleLowerCase('it').includes(needle))
  }, [term, data])
  const index = Math.min(position, Math.max(0, matches.length - 1))
  const update = (value: string | null) => {
    setPosition(0)
    setQuery(value)
  }
  const move = (offset: number) => {
    if (matches.length) setPosition((index + offset + matches.length) % matches.length)
  }
  return { query, term, index, length: matches.length, target: matches[index]?.id, update, move }
}

export function ThreadFind({ find, more }: { find: ReturnType<typeof useThreadFind>; more: boolean }) {
  if (find.query === null) return null
  return (
    <div className="flex shrink-0 items-center gap-1 border-b bg-muted/50 px-3 py-1.5">
      <Search size={16} className="mx-1.5 shrink-0 text-muted-foreground" />
      <input
        type="search"
        autoFocus={!find.query}
        className="min-w-0 flex-1 text-[16px] sm:text-sm"
        aria-label="Cerca nella conversazione"
        placeholder="Cerca nella conversazione"
        maxLength={MAX_SEARCH_TEXT}
        value={find.query}
        onChange={(event) => find.update(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            find.move(event.shiftKey ? -1 : 1)
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            find.update(null)
          }
        }}
      />
      <span className="subtle shrink-0 tabular-nums" role="status">
        {find.term && (more ? '…' : find.length ? `${find.index + 1}/${find.length}` : '0')}
      </span>
      <button
        type="button"
        className="icon-btn"
        aria-label="Precedente"
        title="Precedente"
        disabled={find.length < 2}
        onClick={() => find.move(-1)}
      >
        <ChevronUp />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Successivo"
        title="Successivo"
        disabled={find.length < 2}
        onClick={() => find.move(1)}
      >
        <ChevronDown />
      </button>
      <button type="button" className="icon-btn" aria-label="Chiudi ricerca" title="Chiudi ricerca" onClick={() => find.update(null)}>
        <X />
      </button>
    </div>
  )
}

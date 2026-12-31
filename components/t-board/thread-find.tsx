import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { MAX_SEARCH_TEXT } from '@/lib/board/limits'
import type { ThreadData } from '@/lib/types'

export const useThreadFind = (data: ThreadData, initial?: string) => {
  const [query, setQuery] = useState(initial ?? null)
  const [position, setPosition] = useState(0)
  const term = query?.trim() ?? ''
  const matches = useMemo(() => {
    if (!term) {
      return []
    }
    const needle = term.toLocaleLowerCase('en-GB')
    return [data.root, ...data.replies].filter((message) => message.text.toLocaleLowerCase('en-GB').includes(needle))
  }, [term, data])
  const index = Math.min(position, Math.max(0, matches.length - 1))
  const target = matches[index]?.id
  const found = useMemo(() => (target ? { id: target, term } : null), [target, term])
  const update = (value: string | null) => {
    setPosition(0)
    setQuery(value)
  }
  const move = (offset: number) => {
    if (matches.length) {
      setPosition((index + offset + matches.length) % matches.length)
    }
  }
  return { query, term, index, length: matches.length, found, update, move }
}

const matchPosition = ({ index, length }: { index: number; length: number }) => (length ? `${index + 1}/${length}` : '0')

export const ThreadFind = ({ find, more }: { find: ReturnType<typeof useThreadFind>; more: boolean }) => {
  if (find.query === null) {
    return null
  }
  return (
    <div className="bg-muted/50 flex shrink-0 items-center gap-1 border-b px-3 py-1.5">
      <Search size={16} className="text-muted-foreground mx-1.5 shrink-0" />
      <input
        type="search"
        autoFocus={!find.query}
        className="min-w-0 flex-1 text-[16px] sm:text-sm"
        aria-label="Search in conversation"
        placeholder="Search in conversation"
        maxLength={MAX_SEARCH_TEXT}
        value={find.query}
        onChange={(event) => {
          find.update(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return
          }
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
      <output className="subtle shrink-0 tabular-nums">{find.term && (more ? '…' : matchPosition(find))}</output>
      <button
        type="button"
        className="icon-btn"
        aria-label="Previous"
        title="Previous"
        disabled={find.length < 2}
        onClick={() => {
          find.move(-1)
        }}
      >
        <ChevronUp />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Next"
        title="Next"
        disabled={find.length < 2}
        onClick={() => {
          find.move(1)
        }}
      >
        <ChevronDown />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label="Close search"
        title="Close search"
        onClick={() => {
          find.update(null)
        }}
      >
        <X />
      </button>
    </div>
  )
}

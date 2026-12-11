'use client'

import { useMemo, type ReactNode, type RefObject } from 'react'
import useSWR from 'swr'
import { AtSign } from 'lucide-react'
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
  type TriggerDefinition,
  type TriggerMenuController,
} from '@ui-sdk/react/trigger-menu'
import { mentionCandidates, mentionItemScore, rankMentions, type MentionCandidate, type PeopleResponse } from '@/lib/mentions'
import { cn } from '@/lib/utils'
import { AuthorAvatar } from './author-avatar'

interface MentionMenuProps {
  channel: string
  viewer: string | null
  controller: TriggerMenuController
  /** The field: a TriggerMenuInput, as a textarea or an input. */
  children: ReactNode
}

export function peopleKey(channel: string): string {
  return `/api/people?channel=${encodeURIComponent(channel)}`
}

class PeopleRequestError extends Error {
  constructor(readonly status: number) {
    super(`Richiesta fallita (${status})`)
  }
}

// Like lib/fetcher, but keeps the status: a 401/403/404 means the cached directory must not be offered.
async function fetchPeople(url: string): Promise<PeopleResponse> {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new PeopleRequestError(response.status)
  return response.json() as Promise<PeopleResponse>
}

const TRIGGERS: TriggerDefinition[] = [
  {
    char: '@',
    boundary: 'word',
    pattern: /[\p{L}\p{N}\p{M}_.-]/u,
    maxLength: 40,
    // No `items`: the list below composes the items, and the menu filters them with this, synchronously,
    // on every keystroke. A loader would be debounced, and Enter during the pause would pick a stale match.
    filter: (item, query) => mentionItemScore(item, query),
    insert: (item) => `@${item.value} `,
  },
]

/**
 * @mention suggestions for a composer field, built on ui-sdk's TriggerMenu: it anchors at the caret, owns the
 * keyboard (arrows, Enter/Tab to choose, Escape) and the ARIA, and inserts "@handle " in place of the query.
 * The channel's directory loads with the composer and stays fresh through SWR; the items are rebuilt from it on
 * every render, so a refresh shows up in an open menu too. Nothing matching closes the menu, so Enter sends.
 */
export function MentionMenu({ channel, viewer, controller, children }: MentionMenuProps) {
  const key = peopleKey(channel)
  const { data, error, isLoading } = useSWR<PeopleResponse, PeopleRequestError>(key, fetchPeople, {
    refreshInterval: 60_000,
    revalidateOnFocus: true,
  })
  const errorStatus = error instanceof PeopleRequestError ? error.status : undefined
  const candidates = useMemo(() => mentionCandidates(data, viewer, errorStatus), [data, viewer, errorStatus])
  const loading = isLoading && !candidates.length

  return (
    <TriggerMenu triggers={TRIGGERS} controller={controller} status={loading ? 'loading' : 'idle'}>
      {children}
      <TriggerMenuStatus className="sr-only">
        {(state) => {
          if (state.loading) return 'Carico persone e agenti…'
          if (!state.open || !state.count) return ''
          return `${state.count} ${state.count === 1 ? 'suggerimento' : 'suggerimenti'}. Frecce su e giù per scegliere, Invio per inserire`
        }}
      </TriggerMenuStatus>
      <TriggerMenuContent
        side="top"
        align="start"
        sideOffset={6}
        collisionPadding={8}
        className="z-50 w-72 max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border bg-card text-card-foreground shadow-lg outline-none"
      >
        <TriggerMenuList
          aria-label="Persone e agenti da menzionare"
          className="max-h-80 overflow-y-auto p-1 transition-opacity aria-busy:opacity-60"
        >
          {(state) => {
            if (loading) return <p className="px-2 py-1.5 text-xs text-muted-foreground">Carico…</p>
            return rankMentions(candidates, state.query).map((candidate) => <MentionOption key={candidate.handle} candidate={candidate} />)
          }}
        </TriggerMenuList>
      </TriggerMenuContent>
    </TriggerMenu>
  )
}

function MentionOption({ candidate }: { candidate: MentionCandidate }) {
  const isAgent = candidate.kind !== 'person'
  return (
    <TriggerMenuItem
      value={candidate.handle}
      label={candidate.handle}
      keywords={[candidate.name]}
      className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm data-highlighted:bg-muted"
    >
      <AuthorAvatar handle={candidate.handle} kind={candidate.kind === 'person' ? 'human' : candidate.kind} size="sm" />
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate font-medium">
          {candidate.name}
          {candidate.via && <span className="font-normal text-muted-foreground"> via @{candidate.via}</span>}
        </span>
        <span className="truncate font-mono text-xs text-muted-foreground">@{candidate.handle}</span>
      </span>
      {isAgent && (
        <span className="shrink-0 rounded-sm bg-agent-soft px-1.5 py-0.5 text-[11px] font-medium text-foreground">
          {candidate.kind === 'external-agent' ? 'Agente esterno' : 'Agente'}
        </span>
      )}
    </TriggerMenuItem>
  )
}

interface MentionButtonProps {
  controller: TriggerMenuController
  field: RefObject<HTMLTextAreaElement | HTMLInputElement | null>
  className?: string
}

/** Opens the suggestions without typing "@", for people who don't know the shortcut. */
export function MentionButton({ controller, field, className }: MentionButtonProps) {
  return (
    <button
      type="button"
      aria-label="Menziona qualcuno"
      title="Menziona qualcuno (@)"
      // Keep focus and caret in the field.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        const element = field.current
        if (element) {
          if (document.activeElement !== element) {
            element.focus()
            const end = element.value.length
            element.setSelectionRange(end, end)
          }
          const caret = element.selectionStart ?? element.value.length
          // "@" only opens at a word boundary.
          if (caret > 0 && !/\s/.test(element.value[caret - 1])) controller.insert(' ')
        }
        void controller.open({ trigger: '@' })
      }}
      className={cn(
        'flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
        className,
      )}
    >
      <AtSign className="size-4" aria-hidden />
    </button>
  )
}

'use client'

import { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { AtSign } from 'lucide-react'
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
  type TriggerDefinition,
  type TriggerMenuController,
  type TriggerMenuDataItem,
} from '@ui-sdk/react/trigger-menu'
import { fetchJson } from '@/lib/fetcher'
import { mentionCandidates, rankMentions, type MentionCandidate, type PeopleResponse } from '@/lib/mentions'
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

/**
 * @mention suggestions for a composer field, built on ui-sdk's TriggerMenu: it anchors at the caret, owns the
 * keyboard (arrows, Enter/Tab to choose, Escape) and the ARIA, and inserts "@handle " in place of the query.
 * People load on the first "@" and then stay fresh through SWR.
 */
export function MentionMenu({ channel, viewer, controller, children }: MentionMenuProps) {
  const key = peopleKey(channel)
  const { mutate } = useSWRConfig()
  const [enabled, setEnabled] = useState(false)
  const { data } = useSWR<PeopleResponse>(enabled ? key : null, { refreshInterval: 60_000, revalidateOnFocus: true })
  const candidates = useMemo(() => mentionCandidates(data, viewer), [data, viewer])

  // The loader reads these refs, so its identity (and the menu's triggers) stay stable across renders.
  const candidatesRef = useRef(candidates)
  candidatesRef.current = candidates
  const byHandle = useRef(new Map<string, MentionCandidate>())
  const pending = useRef<Promise<PeopleResponse | undefined> | null>(null)

  const load = useCallback(
    async (query: string): Promise<TriggerMenuDataItem[]> => {
      let list = candidatesRef.current
      if (!list.length) {
        pending.current ??= mutate<PeopleResponse>(key, fetchJson<PeopleResponse>(key), { revalidate: false }).finally(() => {
          pending.current = null
          // From now on SWR keeps the list fresh.
          setEnabled(true)
        })
        list = mentionCandidates(await pending.current.catch(() => undefined), viewer)
      }
      const ranked = rankMentions(list, query)
      for (const candidate of ranked) byHandle.current.set(candidate.handle, candidate)
      return ranked.map((candidate) => ({ value: candidate.handle, label: candidate.handle }))
    },
    [key, mutate, viewer],
  )

  const triggers = useMemo<TriggerDefinition[]>(
    () => [
      {
        char: '@',
        boundary: 'word',
        pattern: /[\p{L}\p{N}\p{M}_.-]/u,
        maxLength: 40,
        items: load,
        insert: (item) => `@${item.value} `,
      },
    ],
    [load],
  )

  return (
    <TriggerMenu triggers={triggers} controller={controller}>
      {children}
      <TriggerMenuStatus className="sr-only">
        {(state) => {
          if (state.loading) return 'Carico persone e agenti…'
          if (!state.open) return ''
          if (!state.count) return 'Nessuna corrispondenza'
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
            const items = state.items as TriggerMenuDataItem[]
            if (!items.length && state.status === 'loading') {
              return <p className="px-2 py-1.5 text-xs text-muted-foreground">Carico…</p>
            }
            return items.map((item) => {
              const candidate = byHandle.current.get(item.value)
              return candidate ? <MentionOption key={item.value} candidate={candidate} /> : null
            })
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

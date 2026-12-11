'use client'

import { useMemo, type ReactNode, type RefObject } from 'react'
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
import { mentionCandidates, mentionItemScore, rankMentions, type MentionCandidate } from '@/lib/mentions'
import { AuthorAvatar } from './author'
import { usePeople } from './workspace-data'

interface MentionMenuProps {
  channel: string
  viewer: string
  controller: TriggerMenuController
  children: ReactNode
}

const TRIGGERS: TriggerDefinition[] = [
  {
    char: '@',
    boundary: 'word',
    pattern: /[\p{L}\p{N}\p{M}_.-]/u,
    maxLength: 40,
    // The SDK debounces a loader, so Enter could select a stale match before the next load.
    filter: mentionItemScore,
    insert: (item) => `@${item.value} `,
  },
]

export function MentionMenu({ channel, viewer, controller, children }: MentionMenuProps) {
  const { data, isLoading } = usePeople(channel)
  const candidates = useMemo(() => mentionCandidates(data, viewer), [data, viewer])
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
}

export function MentionButton({ controller, field }: MentionButtonProps) {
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
      className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    >
      <AtSign className="size-4" aria-hidden />
    </button>
  )
}

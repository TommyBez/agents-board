'use client'

import { Command, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/react/command'
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { Hash, LockKeyhole, MessageSquare, Plus, RefreshCw, Search as SearchIcon, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Suspense, use, useEffect, useRef, useState } from 'react'
import type { ComponentProps } from 'react'
import { z } from 'zod/mini'

import { Avatar } from '@/components/ui/avatar'
import { useDialog } from '@/components/ui/dialog'
import { highlighted } from '@/components/ui/message-body'
import { MAX_SEARCH_TEXT, MIN_SEARCH_TEXT } from '@/lib/board/limits'
import { rankActors } from '@/lib/mentions'
import type { SearchPage } from '@/lib/messages/search'
import { parseSearchQuery, searchPlaceholder } from '@/lib/messages/search-query'
import type { SearchMode } from '@/lib/messages/search-query'
import { snippet } from '@/lib/messages/snippet'
import { channelPath, personPath, threadIn } from '@/lib/spaces/routes'
import type { Directory, WorkspaceActor } from '@/lib/types'

import { DirectoryChannelSelect } from './channel-select'
import { useDates } from './dates'
import { destinations } from './destinations'
import { plural } from './format'
import { paged, Pages } from './paged'
import type { Paged } from './paged'
import { closeNavigation } from './sidebar-nav'
import { ResultsSkeleton } from './skeletons'
import { useTaskComposer } from './task-composer'
import { useSpace } from './use-space'

const SEARCH_DELAY = 230
const MAX_AUTO_ADVANCE = 5
const QUICK_CHANNELS = 6

const searchUrl = (space: string, text: string, channel: string, after?: string) => {
  const query = new URLSearchParams({ q: text })
  if (channel) {
    query.set('channel', channel)
  }
  if (after !== undefined) {
    query.set('after', after)
  }
  return `/api/spazi/${space}/search?${query}`
}

const searchPage: z.ZodMiniType<SearchPage> = z.object({
  items: z.array(
    z.object({ id: z.string(), channel: z.string(), text: z.string(), author: z.string(), replies: z.number(), at: z.string() })
  ),
  next: z.nullable(z.string()),
  channelRequired: z.optional(z.boolean()),
  partial: z.optional(z.boolean()),
  failedChannels: z.optional(z.array(z.string())),
})

interface Searched {
  key: string
  attempt: number
  text: string
  list: Paged<SearchPage>
}

const searching = (space: string, text: string, scope: string, attempt = 0): Searched => ({
  key: `${scope}/${text}`,
  attempt,
  text,
  list: paged((after) => searchUrl(space, text, scope, after), searchPage),
})

interface SearchDialogProps {
  open: boolean
  scope: string
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
  readOnly?: Promise<boolean>
  onClose: () => void
  onNewTask: (selectedScope: string) => void
}

const SearchDialog = ({ open, scope: initialScope, actors, directory, readOnly: resolving, onClose, onNewTask }: SearchDialogProps) => {
  const readOnly = resolving !== undefined && use(resolving)
  const router = useRouter()
  const space = useSpace()
  const pages = destinations(space, readOnly)
  const [scope, setScope] = useState(initialScope)
  const [query, setQuery] = useState('')
  const [searched, setSearched] = useState<Searched | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const scopePicker = useRef<HTMLDivElement>(null)
  useEffect(
    () => () => {
      clearTimeout(timer.current)
    },
    []
  )
  const { mode, text: q, filter, searchesMessages } = parseSearchQuery(query)
  const actions =
    mode === 'all'
      ? [...pages, ...(readOnly ? [] : [{ key: 'nuovo', title: 'Nuovo task', icon: Plus }])].filter((action) =>
          action.title.toLowerCase().includes(filter)
        )
      : []
  const find = (raw: string, where: string, retry = false) => {
    clearTimeout(timer.current)
    const parsed = parseSearchQuery(raw)
    if (!parsed.searchesMessages) {
      setSearched(null)
      return
    }
    setSearched((current) => searching(space, parsed.text, where, retry ? (current?.attempt ?? 0) + 1 : 0))
  }
  const selectScope = (next: string) => {
    setScope(next)
    find(q, next)
  }
  const chooseChannel = () => {
    const trigger = scopePicker.current?.querySelector<HTMLButtonElement>('[role="combobox"]')
    trigger?.focus()
    trigger?.click()
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose()
        }
      }}
    >
      <DialogBackdrop className="overlay" />
      <DialogContent className="modal surface top-[min(16dvh,130px)] max-h-[76dvh] max-w-[640px] translate-y-0">
        <DialogTitle className="sr-only">Cerca in T-Board</DialogTitle>
        <Command
          filter={false}
          query={query}
          onQueryChange={(next) => {
            setQuery(next)
            clearTimeout(timer.current)
            if (!parseSearchQuery(next).searchesMessages) {
              setSearched(null)
              return
            }
            timer.current = setTimeout(() => {
              find(next, scope)
            }, SEARCH_DELAY)
          }}
          className="flex min-h-0 flex-col"
          onAction={(value) => {
            onClose()
            if (value === 'nuovo') {
              onNewTask(scope)
              return
            }
            closeNavigation()
            if (value.startsWith('#')) {
              router.push(channelPath(space, value.slice(1)))
            } else if (value.startsWith('@')) {
              router.push(personPath(space, value.slice(1)))
            } else if (value.startsWith('/')) {
              const [channel, id] = value.slice(1).split('/')
              router.push(threadIn(channelPath(space, channel), id, { find: q }), { scroll: false })
            } else {
              const match = pages.find((page) => page.key === value)
              if (match) {
                router.push(match.href)
              }
            }
          }}
        >
          <div className="flex shrink-0 items-center gap-3 border-b px-4 py-3.5">
            <SearchIcon className="text-muted-foreground size-5 shrink-0" />
            <CommandInput
              data-autofocus
              maxLength={MAX_SEARCH_TEXT}
              aria-label="Cerca in T-Board"
              placeholder={searchPlaceholder(scope)}
              className="min-w-0 flex-1 text-[16px] outline-none focus-visible:outline-none"
            />
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Chiudi ricerca">
              <X />
            </button>
          </div>
          <div ref={scopePicker} className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-1">
            <DirectoryChannelSelect
              directory={directory}
              label="Dove cercare"
              all="Tutti i canali"
              value={scope}
              onChange={selectScope}
              compact
              className="w-[185px] max-w-full"
            />
          </div>
          <CommandList className="min-h-28 overflow-y-auto overscroll-contain p-2.5">
            {searchesMessages &&
              (searched?.key === `${scope}/${q}` ? (
                <Suspense key={`${searched.key}#${searched.attempt}`} fallback={<ResultsSkeleton />}>
                  <Matches
                    text={q}
                    scope={scope}
                    directory={directory}
                    list={searched.list}
                    onChange={(list) => {
                      setSearched({ ...searched, list })
                    }}
                    onRetry={() => {
                      find(q, scope, true)
                    }}
                    onSelectScope={selectScope}
                    onChooseChannel={chooseChannel}
                  />
                </Suspense>
              ) : (
                <ResultsSkeleton />
              ))}
            {actions.length > 0 && (
              <CommandGroup>
                <CommandGroupLabel className="eyebrow block px-2.5 py-1.5">Azioni</CommandGroupLabel>
                {actions.map(({ key, title, icon: Icon }) => (
                  <CommandItem className="menu-item" key={key} value={key}>
                    <Icon />
                    {title}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <Suspense fallback={null}>
              <Suggestions actors={actors} directory={directory} mode={mode} query={q} filter={filter} actions={actions.length} />
            </Suspense>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

interface SuggestionsProps {
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
  mode: SearchMode
  query: string
  filter: string
  actions: number
}

const suggestedPeople = (actors: WorkspaceActor[], mode: SearchMode, filter: string): WorkspaceActor[] => {
  if (mode === 'channels') {
    return []
  }
  if (mode === 'people') {
    return rankActors(actors, filter)
  }
  return filter ? rankActors(actors, filter, 5) : []
}

const Suggestions = ({ actors, directory, mode, query, filter, actions }: SuggestionsProps) => {
  const allChannels = use(directory).channels
  const channels =
    mode === 'people'
      ? []
      : allChannels
          .filter((item) => item.name.toLocaleLowerCase('it').includes(filter))
          .slice(0, mode === 'channels' ? allChannels.length : 5)
  const people = suggestedPeople(use(actors), mode, filter)
  return (
    <>
      {channels.length > 0 && (
        <CommandGroup>
          <CommandGroupLabel className="eyebrow block px-2.5 py-1.5">Canali</CommandGroupLabel>
          {channels.map(({ name, isPrivate }) => (
            <CommandItem key={name} value={`#${name}`} className="menu-item">
              {isPrivate ? <LockKeyhole /> : <Hash />}
              {name}
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {people.length > 0 && (
        <CommandGroup>
          <CommandGroupLabel className="eyebrow block px-2.5 py-1.5">Task di persone e agenti</CommandGroupLabel>
          {people.map((actor) => (
            <CommandItem key={actor.handle} value={`@${actor.handle}`} className="menu-item">
              <Avatar {...actor} size="sm" />
              {actor.name}
              <span className="text-muted-foreground truncate text-xs">@{actor.handle}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {mode === 'people' && !people.length && <p className="subtle p-3">Nessuna persona o agente trovato.</p>}
      {mode === 'channels' && !channels.length && <p className="subtle p-3">Nessun canale trovato.</p>}
      {mode === 'all' && query.length < MIN_SEARCH_TEXT && !channels.length && !people.length && !actions && (
        <p className="subtle p-3">Messaggi · minimo {MIN_SEARCH_TEXT} caratteri</p>
      )}
    </>
  )
}

interface QuickChannelButtonsProps {
  directory: Promise<Directory>
  preferred?: readonly string[]
  onSelect: (channel: string) => void
  onChooseChannel: () => void
}

const NO_PREFERRED: readonly string[] = []

const QuickChannelButtons = ({ directory, preferred = NO_PREFERRED, onSelect, onChooseChannel }: QuickChannelButtonsProps) => {
  const { channels } = use(directory)
  const preferredSet = new Set(preferred)
  const picks = [
    ...channels.filter((item) => preferredSet.has(item.name)),
    ...channels.filter((item) => !preferredSet.has(item.name)),
  ].slice(0, QUICK_CHANNELS)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {picks.map(({ name, isPrivate }) => (
        <button
          key={name}
          type="button"
          className="button small"
          onClick={() => {
            onSelect(name)
          }}
        >
          {isPrivate ? <LockKeyhole className="size-3.5" /> : <Hash className="size-3.5" />}
          {name}
        </button>
      ))}
      <button type="button" className="button small" onClick={onChooseChannel}>
        Scegli un canale
      </button>
    </div>
  )
}

interface MatchesProps {
  text: string
  scope: string
  directory: Promise<Directory>
  list: Paged<SearchPage>
  onChange: (list: Paged<SearchPage>) => void
  onRetry: () => void
  onSelectScope: (scope: string) => void
  onChooseChannel: () => void
}

const Matches = ({ text, scope, directory, list, onChange, onRetry, onSelectScope, onChooseChannel }: MatchesProps) => {
  const { shortDate } = useDates()
  return (
    <Pages list={list} onChange={onChange} label="Altri risultati" autoAdvanceEmpty={MAX_AUTO_ADVANCE}>
      {(pages, denied, { autoAdvancing }) => {
        if (denied) {
          return (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3">
              <p className="subtle">Questo canale non è più disponibile.</p>
              {scope !== '' && (
                <button
                  type="button"
                  className="button small"
                  onClick={() => {
                    onSelectScope('')
                  }}
                >
                  Cerca in tutti i canali
                </button>
              )}
            </div>
          )
        }
        if (pages[0]?.channelRequired === true) {
          return (
            <div className="space-y-2.5 p-3">
              <p className="subtle">Seleziona un canale per cercare questi messaggi.</p>
              <Suspense fallback={null}>
                <QuickChannelButtons directory={directory} onSelect={onSelectScope} onChooseChannel={onChooseChannel} />
              </Suspense>
            </div>
          )
        }
        const rows = pages.flatMap((page) => page.items)
        const isPartial = pages.some((page) => page.partial === true)
        const failedChannels = [...new Set(pages.flatMap((page) => page.failedChannels ?? []))]
        return (
          <>
            {isPartial && (
              <div className="bg-muted/70 mx-2 mb-2 space-y-2 rounded-lg px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="subtle">Elenco incompleto: potrebbero mancare dei risultati.</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" className="button small" onClick={onRetry}>
                      <RefreshCw className="size-3.5" />
                      Riprova
                    </button>
                    {scope === '' && (
                      <button type="button" className="button small" onClick={onChooseChannel}>
                        Scegli un canale
                      </button>
                    )}
                  </div>
                </div>
                {scope === '' && failedChannels.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {failedChannels.slice(0, QUICK_CHANNELS).map((name) => (
                      <button
                        key={name}
                        type="button"
                        className="button small"
                        onClick={() => {
                          onSelectScope(name)
                        }}
                      >
                        <Hash className="size-3.5" />
                        {name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {rows.length > 0 && (
              <CommandGroup>
                <CommandGroupLabel className="eyebrow block px-2.5 py-1.5">Conversazioni</CommandGroupLabel>
                {rows.map((row) => (
                  <CommandItem key={row.id} value={`/${row.channel}/${row.id}`} className="menu-item items-start py-2" label={row.text}>
                    <MessageSquare className="mt-1" />
                    <div className="min-w-0 flex-1">
                      <div className="text-muted-foreground flex items-center gap-2 text-xs">
                        <strong className="text-primary font-medium">#{row.channel}</strong>
                        <span className="truncate">{row.author}</span>
                        <span className="ml-auto shrink-0">{shortDate(row.at)}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 wrap-anywhere">{highlighted(snippet(row.text), text)}</p>
                      {row.replies > 0 && (
                        <p className="text-muted-foreground mt-1 text-xs">{plural(row.replies, 'risposta', 'risposte')}</p>
                      )}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {autoAdvancing && <ResultsSkeleton />}
            {!autoAdvancing && pages.length > 0 && !rows.length && (
              <p className="subtle p-3">Nessun messaggio trovato{(pages.at(-1)?.next ?? null) === null ? '' : ' in questa pagina'}.</p>
            )}
          </>
        )
      }}
    </Pages>
  )
}

interface SearchOwner {
  scope: string
  channel: string
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
  readOnly?: Promise<boolean>
}

export const useSearch = ({ scope, channel, actors, directory, readOnly }: SearchOwner) => {
  const dialog = useDialog()
  const composer = useTaskComposer(directory)
  const create = () => {
    composer.create({ channel })
  }
  const createInScope = (selectedScope: string) => {
    composer.create({ channel: selectedScope || channel })
  }
  const dialogs = (dialog.key > 0 || composer.element) && (
    <>
      {dialog.key > 0 && (
        <Suspense fallback={null}>
          <SearchDialog
            key={dialog.key}
            open={dialog.open}
            scope={scope}
            actors={actors}
            directory={directory}
            readOnly={readOnly}
            onClose={dialog.handleClose}
            onNewTask={createInScope}
          />
        </Suspense>
      )}
      {composer.element}
    </>
  )
  return { search: dialog.handleShow, create, dialogs }
}

type SearchButtonProps = SearchOwner & Omit<ComponentProps<'button'>, 'type' | 'onClick'>

export const SearchButton = ({ scope, channel, actors, directory, readOnly, ...button }: SearchButtonProps) => {
  const { search, dialogs } = useSearch({ scope, channel, actors, directory, readOnly })
  return (
    <>
      <button type="button" aria-haspopup="dialog" {...button} onClick={search} />
      {dialogs}
    </>
  )
}

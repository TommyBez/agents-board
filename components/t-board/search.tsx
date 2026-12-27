'use client'

import { Command, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/react/command'
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { Hash, LockKeyhole, MessageSquare, Plus, Search as SearchIcon, X } from 'lucide-react'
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
})

interface Searched {
  key: string
  text: string
  list: Paged<SearchPage>
}

const searching = (space: string, text: string, scope: string): Searched => ({
  key: `${scope}/${text}`,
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
  onNewTask: () => void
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
  useEffect(
    () => () => {
      clearTimeout(timer.current)
    },
    []
  )
  const q = query.trim()
  const filter = q.toLocaleLowerCase('it').replace(/^[@#]/u, '')
  const actions = [...pages, ...(readOnly ? [] : [{ key: 'nuovo', title: 'Nuovo task', icon: Plus }])].filter((action) =>
    action.title.toLowerCase().includes(filter)
  )
  const find = (text: string, where: string) => {
    clearTimeout(timer.current)
    setSearched(text.length >= MIN_SEARCH_TEXT ? searching(space, text, where) : null)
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
            timer.current = setTimeout(() => {
              find(next.trim(), scope)
            }, SEARCH_DELAY)
          }}
          className="flex min-h-0 flex-col"
          onAction={(value) => {
            onClose()
            if (value === 'nuovo') {
              onNewTask()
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
              placeholder="Cerca messaggi, canali, persone…"
              className="min-w-0 flex-1 text-[16px] outline-none focus-visible:outline-none"
            />
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Chiudi ricerca">
              <X />
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-1">
            <DirectoryChannelSelect
              directory={directory}
              label="Dove cercare"
              all="Tutti i canali"
              value={scope}
              onChange={(next) => {
                setScope(next)
                find(q, next)
              }}
              compact
              className="w-[185px] max-w-full"
            />
          </div>
          <CommandList className="min-h-28 overflow-y-auto overscroll-contain p-2.5">
            {q.length >= MIN_SEARCH_TEXT &&
              (searched?.key === `${scope}/${q}` ? (
                <Suspense key={searched.key} fallback={<ResultsSkeleton />}>
                  <Matches
                    text={q}
                    list={searched.list}
                    onChange={(list) => {
                      setSearched({ ...searched, list })
                    }}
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
              <Suggestions actors={actors} directory={directory} query={q} filter={filter} actions={actions.length} />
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
  query: string
  filter: string
  actions: number
}

const Suggestions = ({ actors, directory, query, filter, actions }: SuggestionsProps) => {
  const channels = use(directory)
    .channels.filter((item) => item.name.includes(filter))
    .slice(0, 5)
  const people = filter || query === '@' ? rankActors(use(actors), filter, query.startsWith('@') ? undefined : 5) : []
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
      {query.length < MIN_SEARCH_TEXT && !channels.length && !people.length && !actions && (
        <p className="subtle p-3">Messaggi · minimo {MIN_SEARCH_TEXT} caratteri</p>
      )}
    </>
  )
}

interface MatchesProps {
  text: string
  list: Paged<SearchPage>
  onChange: (list: Paged<SearchPage>) => void
}

const Matches = ({ text, list, onChange }: MatchesProps) => {
  const { shortDate } = useDates()
  return (
    <Pages list={list} onChange={onChange} label="Altri risultati">
      {(pages, denied) => {
        if (denied) {
          return <p className="subtle p-3">Questo canale non è più disponibile.</p>
        }
        if (pages[0]?.channelRequired === true) {
          return <p className="subtle p-3">Canale richiesto</p>
        }
        const rows = pages.flatMap((page) => page.items)
        return (
          <>
            {pages.some((page) => page.partial === true) && (
              <p className="subtle px-3 py-1">Elenco incompleto: potrebbero mancare dei risultati.</p>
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
            {pages.length > 0 && !rows.length && (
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
            onNewTask={create}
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

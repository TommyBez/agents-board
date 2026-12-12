'use client'

import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Command, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/react/command'
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { Hash, LockKeyhole, MessageSquare, Plus, Search as SearchIcon, X } from 'lucide-react'
import { MAX_SEARCH_TEXT, MIN_SEARCH_TEXT } from '@/lib/board/limits'
import { channelPath } from '@/lib/channels/routes'
import { rankActors } from '@/lib/mentions'
import { searchCursor, searchKey, type SearchPage } from '@/lib/workspace'
import { AuthorAvatar } from './author'
import { highlighted } from './message-body'
import { Choice } from './choice'
import { useDates } from './dates'
import { plural, snippet } from './format'
import { DESTINATIONS, useRoute } from './navigation'
import { useOverlays } from './overlays'
import { More } from './ui'
import { usePages, WorkspaceDirectory } from './workspace-data'

export function Search({ inChannel, onClose }: { inChannel: boolean; onClose: () => void }) {
  const router = useRouter()
  const data = use(WorkspaceDirectory)
  const { channel, go, openThread } = useRoute()
  const { create } = useOverlays()
  const [scope, setScope] = useState(inChannel ? channel : '')
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const q = query.trim()
  const filter = q.toLocaleLowerCase('it').replace(/^[@#]/, '')
  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(q), 230)
    return () => clearTimeout(timeout)
  }, [q])
  const channels = data?.channels.filter((item) => item.path.includes(filter)).slice(0, 5) ?? []
  const actors = filter || q === '@' ? rankActors(data?.actors ?? [], filter, q.startsWith('@') ? undefined : 5) : []
  const actions = [...DESTINATIONS, { key: 'nuovo', title: 'Nuovo task', icon: Plus } as const].filter((action) =>
    action.title.toLowerCase().includes(filter),
  )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogBackdrop className="overlay" />
      <DialogContent className="modal surface top-[min(16dvh,130px)] max-h-[76dvh] max-w-[640px] translate-y-0">
        <DialogTitle className="sr-only">Cerca in Bacheca</DialogTitle>
        <Command
          filter={false}
          query={query}
          onQueryChange={setQuery}
          className="flex min-h-0 flex-col"
          onAction={(value) => {
            onClose()
            if (value === 'nuovo') create()
            else if (value.startsWith('#')) router.push(channelPath(value.slice(1)))
            else if (value.startsWith('@')) go('progetti', { actor: value.slice(1) })
            else if (value.startsWith('/')) openThread(value.slice(1), { match: q })
            else {
              const match = DESTINATIONS.find((page) => page.key === value)
              if (match) go(match.key)
            }
          }}
        >
          <div className="flex shrink-0 items-center gap-3 border-b px-4 py-3.5">
            <SearchIcon className="size-5 shrink-0 text-muted-foreground" />
            <CommandInput
              autoFocus
              maxLength={MAX_SEARCH_TEXT}
              aria-label="Cerca in Bacheca"
              placeholder="Cerca messaggi, canali, persone…"
              className="min-w-0 flex-1 text-[16px] outline-none focus-visible:outline-none"
            />
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Chiudi ricerca">
              <X />
            </button>
          </div>
          <div className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-1">
            <Choice
              label="Dove cercare"
              value={scope}
              onChange={setScope}
              compact className="w-[185px] max-w-full"
              items={[
                { value: '', label: 'Tutti i canali' },
                ...(data?.channels ?? []).map(({ path }) => ({ value: path, label: '#' + path })),
              ]}
            />
          </div>
          <CommandList className="min-h-28 overflow-y-auto overscroll-contain p-2.5">
            {q.length >= MIN_SEARCH_TEXT &&
              (q === debounced ? <Matches key={scope + '/' + q} scope={scope} text={q} /> : <p className="subtle p-3">Cerco…</p>)}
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
            {channels.length > 0 && (
              <CommandGroup>
                <CommandGroupLabel className="eyebrow block px-2.5 py-1.5">Canali</CommandGroupLabel>
                {channels.map(({ path, isPrivate }) => (
                  <CommandItem key={path} value={'#' + path} className="menu-item">
                    {isPrivate ? <LockKeyhole /> : <Hash />}
                    {path}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {actors.length > 0 && (
              <CommandGroup>
                <CommandGroupLabel className="eyebrow block px-2.5 py-1.5">Task di persone e agenti</CommandGroupLabel>
                {actors.map((actor) => (
                  <CommandItem key={actor.handle} value={'@' + actor.handle} className="menu-item">
                    <AuthorAvatar {...actor} size="sm" />
                    {actor.name}
                    <span className="truncate text-xs text-muted-foreground">@{actor.handle}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {q.length < MIN_SEARCH_TEXT && !channels.length && !actors.length && !actions.length && (
              <p className="subtle p-3">Messaggi · minimo {MIN_SEARCH_TEXT} caratteri</p>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function Matches({ scope, text }: { scope: string; text: string }) {
  const { shortDate } = useDates()
  const list = usePages<SearchPage>((cursor) => searchKey(text, scope, cursor), searchCursor)
  if (list.denied) return <p className="subtle p-3">Questo canale non è più disponibile.</p>
  if (list.loading)
    return (
      <p className="subtle p-3" role="status">
        Cerco nei messaggi…
      </p>
    )
  if (list.first?.channelRequired) return <p className="subtle p-3">Canale richiesto</p>
  return (
    <>
      {list.pages.some((page) => page.partial) && <p className="subtle px-3 py-1">Risultati parziali</p>}
      {list.items.length ? (
        <CommandGroup>
          <CommandGroupLabel className="eyebrow block px-2.5 py-1.5">Conversazioni</CommandGroupLabel>
          {list.items.map((row) => (
            <CommandItem key={row.id} value={'/' + row.id} className="menu-item items-start py-2" label={row.text}>
              <MessageSquare className="mt-1" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <strong className="font-medium text-primary">#{row.channel}</strong>
                  <span className="truncate">@{row.author}</span>
                  <span className="ml-auto shrink-0">{shortDate(row.at)}</span>
                </div>
                <p className="mt-1 line-clamp-2 wrap-anywhere">{highlighted(snippet(row.text), text)}</p>
                {row.replies > 0 && <p className="mt-1 text-xs text-muted-foreground">{plural(row.replies, 'risposta', 'risposte')}</p>}
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
      ) : (
        !list.failed && <p className="subtle p-3">Nessun messaggio trovato{list.more ? ' in questa pagina' : ''}.</p>
      )}
      <More list={list} label="Altri risultati" />
    </>
  )
}

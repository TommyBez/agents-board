'use client'

import { Command, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from '@ui-sdk/react/command'
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { useShortcut, useShortcutHint } from '@ui-sdk/react/shortcuts'
import { Hash, LockKeyhole, MessageSquare, Plus, Search as SearchIcon, X } from 'lucide-react'
import { Suspense, useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { z } from 'zod/mini'

import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import type { ButtonProps } from '@/components/ui/button'
import { DialogButton, useDialog, useDialogState } from '@/components/ui/dialog'
import { highlighted } from '@/components/ui/message-body'
import { MAX_SEARCH_TEXT, MIN_SEARCH_TEXT } from '@/lib/board/limits'
import { channelPath, personPath, threadIn } from '@/lib/channels/routes'
import { linkTo } from '@/lib/links'
import { rankActors } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import { cn, plural } from '@/lib/utils'

import { useDates } from './dates'
import { DESTINATIONS } from './destinations'
import { ChannelSelect } from './directory-choice'
import { paged, Pages } from './paged'
import type { Paged } from './paged'
import { ResultsSkeleton } from './skeletons'
import { useTaskComposer } from './task-composer'
import { useLeaveDialog } from './thread-link'
import { useChannel, useDirectory } from './workspace-data'

const SEARCH_DELAY = 230

const searchPage = z.object({
  items: z.array(
    z.object({ id: z.string(), channel: z.string(), text: z.string(), author: z.string(), replies: z.number(), at: z.string() })
  ),
  next: z.nullable(z.string()),
  channelRequired: z.optional(z.boolean()),
  partial: z.optional(z.boolean()),
})

export type SearchPage = z.infer<typeof searchPage>

const searching = (text: string, scope: string) => ({
  key: `${scope}/${text}`,
  list: paged((after) => linkTo('/api/search', { q: text, channel: scope, after }), searchPage),
})

const SearchDialog = ({ scoped, onNewTask }: { scoped: boolean; onNewTask: () => void }) => {
  const { open, handleClose } = useDialogState()
  const leaveTo = useLeaveDialog()
  const channel = useChannel()
  const [scope, setScope] = useState(scoped ? channel : '')
  const [query, setQuery] = useState('')
  const [searched, setSearched] = useState<ReturnType<typeof searching> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(
    () => () => {
      clearTimeout(timer.current)
    },
    []
  )
  const q = query.trim()
  const filter = q.toLocaleLowerCase('it').replace(/^[@#]/u, '')
  const handleNewTask = () => {
    handleClose()
    onNewTask()
  }
  const actions = [
    ...DESTINATIONS.map(({ href, ...page }) => ({ ...page, handleSelect: leaveTo(href) })),
    { key: 'nuovo', title: 'Nuovo task', icon: Plus, handleSelect: handleNewTask },
  ].filter(({ title }) => title.toLowerCase().includes(filter))
  const find = (text: string, where: string) => {
    clearTimeout(timer.current)
    setSearched(text.length >= MIN_SEARCH_TEXT ? searching(text, where) : null)
  }
  return (
    <Dialog open={open} onOpenChange={handleClose}>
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
            <Button icon={X} onClick={handleClose} aria-label="Chiudi ricerca" />
          </div>
          <div className="flex shrink-0 items-center gap-2 px-4 pt-3 pb-1">
            <ChannelSelect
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
            <Group label="Azioni" items={actions}>
              {({ key, title, icon: Icon, handleSelect }) => (
                <CommandItem className="menu-item" key={key} value={key} onSelect={handleSelect}>
                  <Icon />
                  {title}
                </CommandItem>
              )}
            </Group>
            <Suspense fallback={null}>
              <Suggestions query={q} filter={filter} actions={actions.length} />
            </Suspense>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

const Group = <Item,>({ label, items, children }: { label: string; items: Item[]; children: (item: Item) => ReactElement }) =>
  items.length > 0 && (
    <CommandGroup>
      <CommandGroupLabel className="eyebrow block px-2.5 py-1.5">{label}</CommandGroupLabel>
      {items.map((item) => children(item))}
    </CommandGroup>
  )

const Suggestions = ({ query, filter, actions }: { query: string; filter: string; actions: number }) => {
  const known = useDirectory()
  const leaveTo = useLeaveDialog()
  const { agents, people: everyone } = known.everyone
  const channels = known.channels.filter((item) => item.path.includes(filter)).slice(0, 5)
  const people = filter || query === '@' ? rankActors([...agents, ...everyone], filter, query.startsWith('@') ? undefined : 5) : []
  return (
    <>
      <Group label="Canali" items={channels}>
        {({ path, isPrivate }) => (
          <CommandItem key={path} value={`#${path}`} className="menu-item" onSelect={leaveTo(channelPath(path))}>
            {isPrivate ? <LockKeyhole /> : <Hash />}
            {path}
          </CommandItem>
        )}
      </Group>
      <Group label="Task di persone e agenti" items={people}>
        {(actor) => (
          <CommandItem key={actor.handle} value={`@${actor.handle}`} className="menu-item" onSelect={leaveTo(personPath(actor.handle))}>
            <Avatar {...actor} size="sm" />
            {actor.name}
            <span className="text-muted-foreground truncate text-xs">@{actor.handle}</span>
          </CommandItem>
        )}
      </Group>
      {query.length < MIN_SEARCH_TEXT && !channels.length && !people.length && !actions && (
        <p className="subtle p-3">Messaggi · minimo {MIN_SEARCH_TEXT} caratteri</p>
      )}
    </>
  )
}

const Matches = ({ text, list, onChange }: { text: string; list: Paged<SearchPage>; onChange: (list: Paged<SearchPage>) => void }) => {
  const { shortDate } = useDates()
  const leaveTo = useLeaveDialog()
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
            <Group label="Conversazioni" items={rows}>
              {(row) => (
                <CommandItem
                  key={row.id}
                  value={`/${row.channel}/${row.id}`}
                  className="menu-item items-start py-2"
                  label={row.text}
                  onSelect={leaveTo(threadIn(channelPath(row.channel), row.id, { find: text }), false)}
                >
                  <MessageSquare className="mt-1" />
                  <div className="min-w-0 flex-1">
                    <div className="text-muted-foreground flex items-center gap-2 text-xs">
                      <strong className="text-primary font-medium">#{row.channel}</strong>
                      <span className="truncate">@{row.author}</span>
                      <span className="ml-auto shrink-0">{shortDate(row.at)}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 wrap-anywhere">{highlighted(snippet(row.text), text)}</p>
                    {row.replies > 0 && <p className="text-muted-foreground mt-1 text-xs">{plural(row.replies, 'risposta', 'risposte')}</p>}
                  </div>
                </CommandItem>
              )}
            </Group>
            {pages.length > 0 && !rows.length && (
              <p className="subtle p-3">Nessun messaggio trovato{(pages.at(-1)?.next ?? null) === null ? '' : ' in questa pagina'}.</p>
            )}
          </>
        )
      }}
    </Pages>
  )
}

export const SearchButton = ({ scoped = false, ...button }: ButtonProps & { scoped?: boolean }) => {
  const [composer, compose] = useTaskComposer()
  return (
    <>
      <DialogButton icon={SearchIcon} {...button} dialog={<SearchDialog scoped={scoped} onNewTask={compose} />} />
      {composer}
    </>
  )
}

export const SidebarCommands = () => {
  const { handleShow, show } = useDialog()
  const [composer, compose] = useTaskComposer()
  const create = () => {
    compose()
  }
  const hint = useShortcutHint('mod+k')
  useShortcut('mod+k', handleShow, { description: 'Cerca in T-Board' })
  useShortcut('mod+shift+enter', create, { description: 'Crea un task' })
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-keyshortcuts={hint.ariaKeyshortcuts}
        onClick={handleShow}
        className={cn(
          'border-sidebar-border bg-card text-muted-foreground mb-4 flex h-9 w-full items-center gap-2 rounded-lg border px-2.5 text-sm',
          'hover:border-input hover:text-foreground shadow-[0_1px_2px_#10255308]'
        )}
      >
        <SearchIcon size={16} />
        <span>Cerca</span>
        <kbd className="kbd ml-auto" aria-hidden>
          {hint.text}
        </kbd>
      </button>
      {show(<SearchDialog scoped={false} onNewTask={create} />)}
      {composer}
    </>
  )
}

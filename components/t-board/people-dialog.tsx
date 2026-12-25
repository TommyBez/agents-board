'use client'

import { ListPlus, MessageSquarePlus, Search } from 'lucide-react'
import { Suspense, useState } from 'react'

import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import type { ButtonProps } from '@/components/ui/button'
import { DialogButton, Modal, useDialog, useOpenDialog } from '@/components/ui/dialog'
import { personPath } from '@/lib/channels/routes'
import { peopleIn, rankActors } from '@/lib/mentions'
import type { WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { DirectMessageDialog } from './composer'
import { PeopleSkeleton } from './skeletons'
import { useTaskComposer } from './task-composer'
import { useLeaveDialog } from './thread-link'
import { useChannel, useDirectory } from './workspace-data'

export const WriteButton = ({ actor }: { actor: WorkspaceActor }) => (
  <DialogButton
    icon={MessageSquarePlus}
    label={<span className="hidden sm:inline">Scrivi</span>}
    className="max-sm:px-2.5"
    aria-label={`Scrivi a @${actor.handle}`}
    title="Scrivi"
    dialog={<DirectMessageDialog actor={actor} here />}
  />
)

type Scope = 'channel' | 'agents' | 'people'

export const PeopleButton = ({ scope, ...button }: ButtonProps & { scope: Scope }) => {
  const { handleShow, handleClose, show } = useDialog()
  const [writing, write] = useOpenDialog()
  const [composer, compose] = useTaskComposer()
  return (
    <>
      <Button aria-haspopup="dialog" {...button} onClick={handleShow} />
      {show(
        <PeopleDialog
          scope={scope}
          writeTo={(actor) => () => {
            handleClose()
            write(<DirectMessageDialog actor={actor} />)
          }}
          assignTo={(assignee) => () => {
            handleClose()
            compose({ assignee })
          }}
        />
      )}
      {writing}
      {composer}
    </>
  )
}

interface PeopleDialogProps {
  scope: Scope
  writeTo: (actor: WorkspaceActor) => () => void
  assignTo: (handle: string) => () => void
}

const SCOPE_TITLES = { agents: 'Agenti', people: 'Persone' }

const PeopleDialog = (dialog: PeopleDialogProps) => {
  const channel = useChannel()
  const [query, setQuery] = useState('')
  const title = dialog.scope === 'channel' ? `In #${channel}` : SCOPE_TITLES[dialog.scope]
  const list = { ...dialog, channel, title, query, onQuery: setQuery }
  return (
    <Modal title={title} className="max-h-[min(82dvh,670px)] max-w-[500px]">
      <Suspense fallback={<People {...list} />}>
        <KnownPeople {...list} />
      </Suspense>
    </Modal>
  )
}

interface PeopleProps extends PeopleDialogProps {
  channel: string
  title: string
  query: string
  onQuery: (query: string) => void
  results?: WorkspaceActor[]
  viewer?: string
}

const KnownPeople = (list: PeopleProps) => {
  const known = useDirectory()
  const { people, agents } = peopleIn(known, list.channel)
  const results = rankActors(list.scope === 'channel' ? [...people, ...agents] : known.everyone[list.scope], list.query)
  return <People {...list} results={results} viewer={known.viewer} />
}

const People = ({ title, query, onQuery, writeTo, assignTo, results, viewer }: PeopleProps) => {
  const leaveTo = useLeaveDialog()
  const first = results?.[0]
  return (
    <>
      <div className="flex shrink-0 items-center gap-2.5 border-b px-4 sm:px-5">
        <Search className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <input
          type="search"
          data-autofocus
          maxLength={100}
          value={query}
          onChange={(event) => {
            onQuery(event.target.value)
          }}
          aria-label="Cerca partecipanti"
          placeholder="Nome o @utente"
          className="h-12 min-w-0 flex-1 text-[16px] outline-none focus-visible:outline-none"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && first) {
              leaveTo(personPath(first.handle))()
            }
          }}
        />
        {results && (
          <span className="text-muted-foreground text-xs tabular-nums" aria-live="polite">
            {results.length}
            <span className="sr-only"> risultati</span>
          </span>
        )}
      </div>
      <div className={cn('p-2', results && 'scroll-pane')}>
        {!results && <PeopleSkeleton />}
        {results && results.length > 0 && (
          <ul aria-label={title} className="divide-border/70 divide-y">
            {results.map((actor) => (
              <li key={actor.handle} className="flex min-w-0 items-center gap-0.5 py-1 pr-1 sm:gap-1">
                <Button
                  className="hover:bg-muted flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-left sm:px-3"
                  title={`Task di @${actor.handle}`}
                  onClick={leaveTo(personPath(actor.handle))}
                >
                  <Avatar {...actor} />
                  <span className="min-w-0">
                    <span className="sr-only">Task di </span>
                    <span className="block truncate text-sm font-medium">{actor.name}</span>
                    <span className="text-muted-foreground block truncate text-xs">
                      @{actor.handle}
                      {actor.canWrite === false && ' · Sola lettura'}
                    </span>
                  </span>
                </Button>
                {actor.handle !== viewer && (
                  <Button icon={MessageSquarePlus} className="size-10" title={`Scrivi a @${actor.handle}`} onClick={writeTo(actor)} />
                )}
                {actor.canWrite !== false && (
                  <Button icon={ListPlus} className="size-10" title={`Nuovo task per @${actor.handle}`} onClick={assignTo(actor.handle)} />
                )}
              </li>
            ))}
          </ul>
        )}
        {results?.length === 0 && <p className="subtle p-5 text-center">Nessun risultato</p>}
      </div>
    </>
  )
}

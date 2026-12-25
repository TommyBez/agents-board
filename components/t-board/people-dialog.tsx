'use client'

import { ListPlus, MessageSquarePlus, Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Suspense, useState } from 'react'
import type { ComponentProps } from 'react'

import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Modal, useDialog, useDialogState, useOpenDialog } from '@/components/ui/dialog'
import { personPath } from '@/lib/channels/routes'
import { peopleIn, rankActors } from '@/lib/mentions'
import type { WorkspaceActor } from '@/lib/types'

import { DirectMessageDialog } from './composer'
import { closeNavigation } from './sidebar-nav'
import { PeopleSkeleton } from './skeletons'
import { useTaskComposer } from './task-composer'
import { useChannel, useDirectory } from './workspace-data'

type Scope = 'channel' | 'agents' | 'people'

export const PeopleButton = ({ scope, ...button }: ComponentProps<'button'> & { scope: Scope }) => {
  const dialog = useDialog()
  const [writing, write] = useOpenDialog()
  const [composer, compose] = useTaskComposer()
  return (
    <>
      <button type="button" aria-haspopup="dialog" {...button} onClick={dialog.handleShow} />
      {dialog.show(
        <PeopleDialog
          scope={scope}
          onWrite={(actor) => {
            dialog.handleClose()
            write(<DirectMessageDialog actor={actor} />)
          }}
          onAssign={(assignee) => {
            dialog.handleClose()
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
  onWrite: (actor: WorkspaceActor) => void
  onAssign: (handle: string) => void
}

const SCOPE_TITLES = { agents: 'Agenti', people: 'Persone' }

const PeopleDialog = (list: PeopleDialogProps) => {
  const { handleClose } = useDialogState()
  const router = useRouter()
  const channel = useChannel()
  const [query, setQuery] = useState('')
  const title = list.scope === 'channel' ? `In #${channel}` : SCOPE_TITLES[list.scope]
  const search = { query, onQuery: setQuery }
  return (
    <Modal title={title} className="max-h-[min(82dvh,670px)] max-w-[500px]">
      <Suspense
        fallback={
          <>
            <SearchRow {...search} />
            <div className="p-2">
              <PeopleSkeleton />
            </div>
          </>
        }
      >
        <PeopleResults
          {...list}
          {...search}
          channel={channel}
          title={title}
          onView={(actor) => {
            handleClose()
            closeNavigation()
            router.push(personPath(actor.handle))
          }}
        />
      </Suspense>
    </Modal>
  )
}

interface SearchRowProps {
  query: string
  onQuery: (query: string) => void
  first?: WorkspaceActor
  count?: number
  onView?: (actor: WorkspaceActor) => void
}

const SearchRow = ({ query, onQuery, first, count, onView }: SearchRowProps) => (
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
          onView?.(first)
        }
      }}
    />
    {count !== undefined && (
      <span className="text-muted-foreground text-xs tabular-nums" aria-live="polite">
        {count}
        <span className="sr-only"> risultati</span>
      </span>
    )}
  </div>
)

interface PeopleResultsProps extends PeopleDialogProps, SearchRowProps {
  channel: string
  title: string
  onView: (actor: WorkspaceActor) => void
}

const PeopleResults = ({ scope, channel, query, onQuery, title, onView, onWrite, onAssign }: PeopleResultsProps) => {
  const known = useDirectory()
  const { people, agents } = peopleIn(known, channel)
  const results = rankActors(scope === 'channel' ? [...people, ...agents] : known.everyone[scope], query)
  return (
    <>
      <SearchRow query={query} onQuery={onQuery} first={results[0]} count={results.length} onView={onView} />
      <div className="scroll-pane p-2">
        {results.length ? (
          <ul aria-label={title} className="divide-border/70 divide-y">
            {results.map((actor) => (
              <li key={actor.handle} className="flex min-w-0 items-center gap-0.5 py-1 pr-1 sm:gap-1">
                <button
                  type="button"
                  className="hover:bg-muted flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-left sm:px-3"
                  title={`Task di @${actor.handle}`}
                  onClick={() => {
                    onView(actor)
                  }}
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
                </button>
                {actor.handle !== known.viewer && (
                  <Button
                    icon={MessageSquarePlus}
                    className="size-10"
                    title={`Scrivi a @${actor.handle}`}
                    onClick={() => {
                      onWrite(actor)
                    }}
                  />
                )}
                {actor.canWrite !== false && (
                  <Button
                    icon={ListPlus}
                    className="size-10"
                    title={`Nuovo task per @${actor.handle}`}
                    onClick={() => {
                      onAssign(actor.handle)
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="subtle p-5 text-center">Nessun risultato</p>
        )}
      </div>
    </>
  )
}

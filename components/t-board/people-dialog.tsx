'use client'

import { ListPlus, MessageSquarePlus, Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Suspense, use, useState } from 'react'
import type { ComponentProps } from 'react'

import { Avatar } from '@/components/ui/avatar'
import { Modal, useDialog } from '@/components/ui/dialog'
import { peopleIn, rankActors } from '@/lib/mentions'
import { personPath } from '@/lib/spaces/routes'
import type { Directory, WorkspaceActor } from '@/lib/types'

import { clientSide, useChannelMemberManagement } from './channel-members'
import type { ChannelManagement } from './channel-members'
import { DirectMessageDialog } from './composer'
import { closeNavigation } from './sidebar-nav'
import { PeopleSkeleton } from './skeletons'
import { useTaskComposer } from './task-composer'
import { useSpace } from './use-space'

export type PeopleScope = { scope: 'channel' } | { scope: 'agents' | 'people'; actors: Promise<WorkspaceActor[]> }

interface PeopleButtonProps extends Omit<ComponentProps<'button'>, 'type' | 'onClick'> {
  people: PeopleScope
  channel: string
  directory: Promise<Directory>
  scheduledFiles: boolean
  externalSync?: boolean | Promise<boolean>
  readOnly: boolean
  management?: ChannelManagement
}

export const PeopleButton = ({
  people,
  channel,
  directory,
  scheduledFiles,
  externalSync,
  readOnly,
  management,
  ...button
}: PeopleButtonProps) => {
  const dialog = useDialog()
  const writing = useDialog()
  const [recipient, setRecipient] = useState<WorkspaceActor | null>(null)
  const composer = useTaskComposer(directory)
  return (
    <>
      <button type="button" aria-haspopup="dialog" {...button} onClick={dialog.handleShow} />
      {dialog.key > 0 && (
        <PeopleDialog
          key={dialog.key}
          open={dialog.open}
          people={people}
          channel={channel}
          directory={directory}
          readOnly={readOnly}
          management={management}
          onClose={dialog.handleClose}
          onWrite={(actor) => {
            dialog.handleClose()
            setRecipient(actor)
            writing.handleShow()
          }}
          onAssign={(assignee) => {
            dialog.handleClose()
            composer.create({ channel, assignee })
          }}
        />
      )}
      {recipient && (
        <DirectMessageDialog
          key={writing.key}
          open={writing.open}
          actor={recipient}
          channel={channel}
          directory={directory}
          scheduledFiles={scheduledFiles}
          externalSync={externalSync}
          onClose={writing.handleClose}
        />
      )}
      {composer.element}
    </>
  )
}

interface PeopleDialogProps {
  open: boolean
  people: PeopleScope
  channel: string
  directory: Promise<Directory>
  readOnly: boolean
  management?: ChannelManagement
  onClose: () => void
  onWrite: (actor: WorkspaceActor) => void
  onAssign: (handle: string) => void
}

const SCOPE_TITLES = { agents: 'Agents', people: 'People' }

const dialogTitle = (management: ChannelManagement | undefined, people: PeopleScope, channel: string) => {
  if (management) {
    return `Members of #${channel}`
  }
  return people.scope === 'channel' ? `In #${channel}` : SCOPE_TITLES[people.scope]
}

const PeopleDialog = ({ open, people, channel, management, readOnly, onClose, ...list }: PeopleDialogProps) => {
  const router = useRouter()
  const space = useSpace()
  const [query, setQuery] = useState('')
  const title = dialogTitle(management, people, channel)
  const search = { query, onQuery: setQuery }
  const manage = useChannelMemberManagement({ channel, management, readOnly })
  return (
    <Modal open={open} title={title} onClose={onClose} busy={manage.pending} className="max-h-[min(82dvh,670px)] max-w-[520px]">
      {manage.addSection}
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
          people={people}
          channel={channel}
          readOnly={readOnly}
          management={management}
          pending={manage.pending}
          onRemove={manage.handleRemove}
          title={title}
          onView={(actor) => {
            onClose()
            closeNavigation()
            router.push(personPath(space, actor.handle))
          }}
        />
      </Suspense>
      {manage.confirmDialog}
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
      aria-label="Search participants"
      placeholder="Name or @handle"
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
        <span className="sr-only">{count === 1 ? ' result' : ' results'}</span>
      </span>
    )}
  </div>
)

interface PeopleResultsProps extends Omit<PeopleDialogProps, 'open' | 'onClose'>, SearchRowProps {
  title: string
  pending: boolean
  onRemove: (handle: string) => void
  onView: (actor: WorkspaceActor) => void
}

const PeopleResults = ({
  people,
  channel,
  directory,
  readOnly,
  management,
  pending,
  onRemove,
  query,
  onQuery,
  title,
  onView,
  onWrite,
  onAssign,
}: PeopleResultsProps) => {
  const known = use(directory)
  const everyone = people.scope === 'channel' ? null : use(people.actors)
  const members = peopleIn(known, channel)
  const actors: WorkspaceActor[] = everyone
    ? everyone.filter((actor) => (actor.kind === 'human') === (people.scope === 'people'))
    : [...members.people, ...members.agents]
  const memberByHandle = new Map(management?.data.members.map((member) => [member.handle, member]))
  const results = rankActors(actors, query)
  return (
    <>
      <SearchRow query={query} onQuery={onQuery} first={results[0]} count={results.length} onView={onView} />
      <div className="scroll-pane p-2">
        {results.length ? (
          <ul aria-label={title} className="divide-border/70 divide-y">
            {results.map((actor) => {
              const privateMember = memberByHandle.get(actor.handle)
              const isOwner = management !== undefined && actor.handle === management.data.owner
              const isViewer = management !== undefined && actor.handle === management.viewer
              const removable = management !== undefined && !readOnly && management.data.removable.includes(actor.handle)
              return (
                <li key={actor.handle} className="flex min-w-0 items-center gap-0.5 py-1 pr-1 sm:gap-1">
                  <button
                    type="button"
                    className="hover:bg-muted flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-left sm:px-3"
                    title={`Tasks of @${actor.handle}`}
                    onClick={() => {
                      onView(actor)
                    }}
                  >
                    <Avatar {...actor} />
                    <span className="min-w-0 flex-1">
                      <span className="sr-only">Tasks of </span>
                      <span className="flex items-baseline gap-2">
                        <span className="truncate text-sm font-medium">{actor.name}</span>
                        {isOwner && <span className="subtle shrink-0 text-xs">Creator</span>}
                      </span>
                      <span className="text-muted-foreground block truncate text-xs">
                        @{actor.handle}
                        {management && clientSide(privateMember?.side, management.client)}
                        {isViewer && ' · You'}
                        {actor.canWrite === false && ' · Read only'}
                      </span>
                    </span>
                  </button>
                  {!readOnly && actor.handle !== known.viewer && (
                    <button
                      type="button"
                      className="icon-btn size-9 sm:size-10"
                      title={`Message @${actor.handle} in the channel`}
                      aria-label={`Message @${actor.handle} in the channel`}
                      onClick={() => {
                        onWrite(actor)
                      }}
                    >
                      <MessageSquarePlus />
                    </button>
                  )}
                  {!readOnly && actor.canWrite !== false && (
                    <button
                      type="button"
                      className="icon-btn size-9 sm:size-10"
                      title={`New task for @${actor.handle}`}
                      aria-label={`New task for @${actor.handle}`}
                      onClick={() => {
                        onAssign(actor.handle)
                      }}
                    >
                      <ListPlus />
                    </button>
                  )}
                  {removable && (
                    <button
                      type="button"
                      className="filter-btn"
                      disabled={pending}
                      onClick={() => {
                        onRemove(actor.handle)
                      }}
                      aria-label={isViewer ? 'Leave' : `Remove @${actor.handle}`}
                    >
                      {isViewer ? 'Leave' : 'Remove'}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="subtle p-5 text-center">No results</p>
        )}
      </div>
    </>
  )
}

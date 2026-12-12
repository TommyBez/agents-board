'use client'

import { use, useState } from 'react'
import { UserPlus, Users } from 'lucide-react'
import { addChannelMember, removeChannelMember } from '@/lib/channels/actions'
import type { ChannelMembersView } from '@/lib/types'
import { AuthorAvatar } from './author'
import { Choice } from './choice'
import { ErrorNote, Modal, useAction } from './ui'
import { useChannelExit, useWorkspaceUpdates, WorkspaceDirectory } from './workspace-data'

interface ChannelMembersProps {
  channel: string
  viewer: string
  data: ChannelMembersView
}

export function ChannelMembers(props: ChannelMembersProps) {
  const [open, setOpen] = useState(false)
  const count = props.data.members.length
  return (
    <>
      <button
        type="button"
        className="button small mr-1 text-muted-foreground"
        aria-haspopup="dialog"
        aria-label={`Membri di #${props.channel} (${count})`}
        title="Membri del canale"
        onClick={() => setOpen(true)}
      >
        <Users />
        {count}
      </button>
      {open && <MemberDialog {...props} close={() => setOpen(false)} />}
    </>
  )
}

function MemberDialog({ channel, viewer, data, close }: ChannelMembersProps & { close: () => void }) {
  const { run, pending, error, clear } = useAction()
  const directory = use(WorkspaceDirectory)
  const refresh = useWorkspaceUpdates()
  const exit = useChannelExit()
  const [handle, select] = useState('')
  const [removing, confirm] = useState<string | null>(null)
  const people = directory?.actors.filter((actor) => actor.kind === 'human') ?? []
  const candidates = people.filter((actor) => !data.members.includes(actor.handle))
  const leaving = removing === viewer

  return (
    <Modal
      title={removing ? (leaving ? `Uscire da #${channel}?` : `Rimuovere @${removing}?`) : `Membri di #${channel}`}
      onClose={close}
      busy={pending}
    >
      <div className="scroll-pane space-y-4 p-5">
        {removing ? (
          <>
            <p className="text-sm text-secondary-foreground">
              {leaving ? 'Tu e i tuoi agenti perderete' : `@${removing} e i suoi agenti perderanno`} l’accesso a #{channel}. Gli invii
              programmati nel canale verranno annullati per questo account.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="button"
                disabled={pending}
                onClick={() => {
                  confirm(null)
                  clear()
                }}
              >
                Annulla
              </button>
              <button
                type="button"
                className="button danger"
                disabled={pending}
                onClick={() =>
                  run(
                    () => removeChannelMember({ channel, handle: removing }),
                    () => {
                      confirm(null)
                      if (leaving) {
                        close()
                        void exit()
                      } else void refresh.members(channel)
                    },
                  )
                }
              >
                {leaving ? 'Esci dal canale' : 'Rimuovi dal canale'}
              </button>
            </div>
          </>
        ) : (
          <>
            {candidates.length > 0 && (
              <form
                className="flex items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (handle)
                    run(
                      () => addChannelMember({ channel, handle }),
                      () => {
                        select('')
                        void refresh.members(channel)
                      },
                    )
                }}
              >
                <Choice
                  label="Aggiungi persona"
                  placeholder="Nome o handle"
                  className="flex-1"
                  searchable
                  items={candidates.map((person) => ({
                    value: person.handle,
                    label: `${person.name} (@${person.handle})`,
                    icon: <AuthorAvatar {...person} size="xs" />,
                  }))}
                  value={handle}
                  onChange={(value) => {
                    select(value)
                    clear()
                  }}
                  disabled={pending}
                />
                <button className="button primary h-10" type="submit" disabled={!handle || pending} aria-label="Aggiungi">
                  <UserPlus />
                  <span className="hidden sm:inline">Aggiungi</span>
                </button>
              </form>
            )}
            <ul className="divide-y">
              {data.members.map((member) => {
                const owner = member === data.owner
                const person = people.find((actor) => actor.handle === member)
                return (
                  <li key={member} className="flex items-center gap-3 py-2.5">
                    <AuthorAvatar handle={member} kind="human" />
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="truncate font-medium">{person?.name ?? member}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        @{member}
                        {member === viewer && ' · Tu'}
                      </div>
                    </div>
                    {owner ? (
                      <span className="subtle">Creatore</span>
                    ) : (
                      (data.viewerIsOwner || member === viewer) && (
                        <button
                          type="button"
                          className="filter-btn"
                          disabled={pending}
                          onClick={() => {
                            confirm(member)
                            clear()
                          }}
                          aria-label={member === viewer ? 'Esci' : `Rimuovi @${member}`}
                        >
                          {member === viewer ? 'Esci' : 'Rimuovi'}
                        </button>
                      )
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <ErrorNote error={error} />
      </div>
    </Modal>
  )
}

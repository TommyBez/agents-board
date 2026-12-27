'use client'

import { UserPlus, Users } from 'lucide-react'
import { Suspense, use, useActionState, useState } from 'react'

import { submitted } from '@/components/ui/action-form'
import { Avatar } from '@/components/ui/avatar'
import { ConfirmDialog, Modal, useDialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import type { ActionResult } from '@/lib/action-result'
import { addChannelMember, removeChannelMember } from '@/lib/channels/actions'
import type { Participant } from '@/lib/spaces/model'
import type { ChannelMember, ChannelMembersView } from '@/lib/types'

import { Choice } from './choice'
import { useSpace } from './use-space'

interface ChannelMembersProps {
  channel: string
  client: string
  data: ChannelMembersView
  viewer: string
  actors: Promise<Participant[]>
}

const clientSide = ({ side }: ChannelMember, client: string): string => (side === 'client' ? ` · ${client}` : '')

export const ChannelMembers = (props: ChannelMembersProps) => {
  const dialog = useDialog()
  const count = props.data.members.length
  return (
    <>
      <button
        type="button"
        className="button small text-muted-foreground mr-1"
        aria-haspopup="dialog"
        aria-label={`Membri di #${props.channel} (${count})`}
        title="Membri del canale"
        onClick={dialog.handleShow}
      >
        <Users />
        {count}
      </button>
      {dialog.key > 0 && <MemberDialog key={dialog.key} {...props} open={dialog.open} onClose={dialog.handleClose} />}
    </>
  )
}

interface MemberDialogProps extends ChannelMembersProps {
  open: boolean
  onClose: () => void
}

const MemberDialog = ({ open, channel, client, data, viewer, actors, onClose }: MemberDialogProps) => {
  const space = useSpace()
  const [handle, setHandle] = useState('')
  const [state, add, pending] = useActionState(
    submitted(
      async () => await addChannelMember({ space, channel, handle }),
      () => {
        setHandle('')
      }
    ),
    null
  )
  const [dismissed, setDismissed] = useState<ActionResult | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const confirm = useDialog()
  const leaving = removing === viewer
  return (
    <Modal open={open} title={`Membri di #${channel}`} onClose={onClose} busy={pending}>
      <div className="scroll-pane space-y-4 p-5">
        {data.viewerMayAdd && (
          <Suspense fallback={null}>
            <AddMember
              actors={actors}
              client={client}
              members={data.members}
              handle={handle}
              pending={pending}
              action={add}
              onSelect={(value) => {
                setHandle(value)
                setDismissed(state)
              }}
            />
          </Suspense>
        )}
        <ul className="divide-y">
          {data.members.map((member) => (
            <li key={member.handle} className="flex items-center gap-3 py-2.5">
              <Avatar {...member} />
              <div className="min-w-0 flex-1 text-sm">
                <div className="flex items-baseline gap-2">
                  <span className="truncate font-medium">{member.name}</span>
                  {member.handle === data.owner && <span className="subtle shrink-0">Creatore</span>}
                </div>
                <div className="text-muted-foreground truncate text-xs">
                  @{member.handle}
                  {clientSide(member, client)}
                  {member.handle === viewer && ' · Tu'}
                </div>
              </div>
              {data.removable.includes(member.handle) && (
                <button
                  type="button"
                  className="filter-btn"
                  disabled={pending}
                  onClick={() => {
                    setRemoving(member.handle)
                    confirm.handleShow()
                    setDismissed(state)
                  }}
                  aria-label={member.handle === viewer ? 'Esci' : `Rimuovi @${member.handle}`}
                >
                  {member.handle === viewer ? 'Esci' : 'Rimuovi'}
                </button>
              )}
            </li>
          ))}
        </ul>
        <ErrorNote error={state !== dismissed && state?.ok === false ? state.error : null} />
      </div>
      {removing !== null && (
        <ConfirmDialog
          key={confirm.key}
          open={confirm.open}
          title={leaving ? `Uscire da #${channel}?` : `Rimuovere @${removing}?`}
          confirm={leaving ? 'Esci dal canale' : 'Rimuovi dal canale'}
          action={async () => await removeChannelMember({ space, channel, handle: removing })}
          onClose={confirm.handleClose}
        >
          {leaving ? 'Tu e i tuoi agenti perderete' : `@${removing} e i suoi agenti perderanno`} l’accesso a #{channel}. Gli invii
          programmati nel canale verranno annullati per questo account. I task aperti assegnati a chi esce, o che ha dato agli agenti
          interni, torneranno senza responsabile. Le decisioni che ha chiesto verranno ritirate. Le decisioni in attesa di una sua risposta
          andranno chieste di nuovo.
        </ConfirmDialog>
      )}
    </Modal>
  )
}

interface AddMemberProps {
  actors: Promise<Participant[]>
  client: string
  members: ChannelMember[]
  handle: string
  pending: boolean
  action: (form: FormData) => void
  onSelect: (handle: string) => void
}

const AddMember = ({ actors, client, members, handle, pending, action, onSelect }: AddMemberProps) => {
  const inside = new Set(members.map((member) => member.handle))
  const candidates = use(actors).filter((actor) => actor.kind === 'human' && !inside.has(actor.handle))
  if (!candidates.length) {
    return null
  }
  return (
    <form className="flex items-center gap-2" action={action}>
      <Choice
        label="Aggiungi persona"
        placeholder="Nome o handle"
        className="flex-1"
        items={candidates.map((person) => ({
          value: person.handle,
          label: `${person.name} (@${person.handle})${clientSide(person, client)}`,
          icon: <Avatar {...person} size="xs" />,
        }))}
        value={handle}
        onChange={onSelect}
        disabled={pending}
      />
      <button className="button primary h-10" type="submit" disabled={!handle || pending} aria-label="Aggiungi">
        <UserPlus />
        <span className="hidden sm:inline">Aggiungi</span>
      </button>
    </form>
  )
}

'use client'

import { UserPlus } from 'lucide-react'
import { Suspense, use, useActionState, useState } from 'react'

import { submitted } from '@/components/ui/action-form'
import { Avatar } from '@/components/ui/avatar'
import { ConfirmDialog, useDialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import type { ActionResult } from '@/lib/action-result'
import { addChannelMember, removeChannelMember } from '@/lib/channels/actions'
import type { Participant } from '@/lib/spaces/model'
import type { ChannelMember, ChannelMembersView } from '@/lib/types'

import { Choice } from './choice'
import { useSpace } from './use-space'

export interface ChannelManagement {
  client: string
  data: ChannelMembersView
  viewer: string
  actors: Promise<Participant[]>
}

export const clientSide = (side: ChannelMember['side'] | undefined, client: string): string => (side === 'client' ? ` · ${client}` : '')

export const useChannelMemberManagement = ({
  channel,
  management,
  readOnly,
}: {
  channel: string
  management?: ChannelManagement
  readOnly: boolean
}) => {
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
  const handleRemove = (target: string) => {
    setRemoving(target)
    confirm.handleShow()
    setDismissed(state)
  }
  const error = state !== dismissed && state?.ok === false ? state.error : null
  const leaving = management !== undefined && removing === management.viewer
  const addSection =
    management && !readOnly && management.data.viewerMayAdd ? (
      <Suspense fallback={null}>
        <AddMember
          actors={management.actors}
          client={management.client}
          members={management.data.members}
          handle={handle}
          pending={pending}
          error={error}
          action={add}
          onSelect={(value) => {
            setHandle(value)
            setDismissed(state)
          }}
        />
      </Suspense>
    ) : null
  const confirmDialog =
    management && removing !== null ? (
      <ConfirmDialog
        key={confirm.key}
        open={confirm.open}
        title={leaving ? `Uscire da #${channel}?` : `Rimuovere @${removing}?`}
        confirm={leaving ? 'Esci dal canale' : 'Rimuovi dal canale'}
        action={async () => await removeChannelMember({ space, channel, handle: removing })}
        onClose={confirm.handleClose}
      >
        {leaving ? 'Tu e i tuoi agenti perderete' : `@${removing} e i suoi agenti perderanno`} l’accesso a #{channel}. Gli invii programmati
        nel canale verranno annullati per questo account. I task aperti assegnati a chi esce, o che ha dato agli agenti interni, torneranno
        senza responsabile. Le decisioni che ha chiesto verranno ritirate. Le decisioni in attesa di una sua risposta andranno chieste di
        nuovo.
      </ConfirmDialog>
    ) : null
  return { pending, handleRemove, addSection, confirmDialog }
}

interface AddMemberProps {
  actors: Promise<Participant[]>
  client: string
  members: ChannelMember[]
  handle: string
  pending: boolean
  error: string | null
  action: (form: FormData) => void
  onSelect: (handle: string) => void
}

const AddMember = ({ actors, client, members, handle, pending, error, action, onSelect }: AddMemberProps) => {
  const inside = new Set(members.map((member) => member.handle))
  const candidates = use(actors).filter((actor) => actor.kind === 'human' && !inside.has(actor.handle))
  if (!candidates.length && error === null) {
    return null
  }
  return (
    <div className="shrink-0 space-y-2 border-b px-4 py-3 sm:px-5">
      {candidates.length > 0 && (
        <form className="flex items-center gap-2" action={action}>
          <Choice
            label="Aggiungi persona"
            placeholder="Nome o handle"
            className="flex-1"
            items={candidates.map((person) => ({
              value: person.handle,
              label: `${person.name} (@${person.handle})${clientSide(person.side, client)}`,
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
      )}
      <ErrorNote error={error} />
    </div>
  )
}

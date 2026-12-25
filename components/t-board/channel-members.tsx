'use client'

import { UserPlus, Users } from 'lucide-react'
import { Suspense, useState } from 'react'
import type { ComponentProps } from 'react'

import { useSubmission } from '@/components/ui/action-form'
import { Avatar } from '@/components/ui/avatar'
import { ConfirmDialog, DialogButton, Modal, useOpenDialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { addChannelMember, removeChannelMember } from '@/lib/channels/actions'
import type { ChannelMembersView } from '@/lib/channels/members'
import type { NamedActor } from '@/lib/types'

import { Choice } from './choice'
import { useDirectory, useViewer } from './workspace-data'

interface ChannelMembersProps {
  channel: string
  data: ChannelMembersView
}

export const ChannelMembers = (props: ChannelMembersProps) => {
  const count = props.data.members.length
  return (
    <DialogButton
      icon={Users}
      label={count}
      className="small text-muted-foreground mr-1"
      aria-label={`Membri di #${props.channel} (${count})`}
      title="Membri del canale"
      dialog={<MemberDialog {...props} />}
    />
  )
}

const MemberDialog = ({ channel, data }: ChannelMembersProps) => {
  const viewer = useViewer()
  const [handle, setHandle] = useState('')
  const { form, pending, error, dismiss } = useSubmission(
    async () => await addChannelMember({ channel, handle }),
    () => {
      setHandle('')
    }
  )
  const [confirmation, confirm] = useOpenDialog()
  return (
    <Modal title={`Membri di #${channel}`} busy={pending}>
      <div className="scroll-pane space-y-4 p-5">
        <Suspense fallback={null}>
          <AddMember
            members={data.members}
            handle={handle}
            pending={pending}
            form={form}
            onSelect={(value) => {
              setHandle(value)
              dismiss()
            }}
          />
        </Suspense>
        <ul className="divide-y">
          {data.members.map((member) => (
            <li key={member.handle} className="flex items-center gap-3 py-2.5">
              <Avatar {...member} />
              <div className="min-w-0 flex-1 text-sm">
                <div className="truncate font-medium">{member.name}</div>
                <div className="text-muted-foreground truncate text-xs">
                  @{member.handle}
                  {member.handle === viewer.handle && ' · Tu'}
                </div>
              </div>
              {member.handle === data.owner ? (
                <span className="subtle">Creatore</span>
              ) : (
                data.removable.includes(member.handle) && (
                  <button
                    type="button"
                    className="filter-btn"
                    disabled={pending}
                    onClick={() => {
                      confirm(<RemoveMemberDialog channel={channel} handle={member.handle} leaving={member.handle === viewer.handle} />)
                      dismiss()
                    }}
                    aria-label={member.handle === viewer.handle ? 'Esci' : `Rimuovi @${member.handle}`}
                  >
                    {member.handle === viewer.handle ? 'Esci' : 'Rimuovi'}
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
        <ErrorNote error={error} />
      </div>
      {confirmation}
    </Modal>
  )
}

const RemoveMemberDialog = ({ channel, handle, leaving }: { channel: string; handle: string; leaving: boolean }) => (
  <ConfirmDialog
    title={leaving ? `Uscire da #${channel}?` : `Rimuovere @${handle}?`}
    confirm={leaving ? 'Esci dal canale' : 'Rimuovi dal canale'}
    action={async () => await removeChannelMember({ channel, handle })}
  >
    {leaving ? 'Tu e i tuoi agenti perderete' : `@${handle} e i suoi agenti perderanno`} l’accesso a #{channel}. Gli invii programmati nel
    canale verranno annullati per questo account.
  </ConfirmDialog>
)

interface AddMemberProps {
  members: NamedActor[]
  handle: string
  pending: boolean
  form: ComponentProps<'form'>
  onSelect: (handle: string) => void
}

const AddMember = ({ members, handle, pending, form, onSelect }: AddMemberProps) => {
  const inside = new Set(members.map((member) => member.handle))
  const candidates = useDirectory().everyone.people.filter((person) => !inside.has(person.handle))
  if (!candidates.length) {
    return null
  }
  return (
    <form className="flex items-center gap-2" {...form}>
      <Choice
        label="Aggiungi persona"
        placeholder="Nome o handle"
        className="flex-1"
        items={candidates.map((person) => ({
          value: person.handle,
          label: `${person.name} (@${person.handle})`,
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

'use client'

import { Archive, Bell, BellRing, LockKeyhole, Plus } from 'lucide-react'
import { useOptimistic, useState, useTransition } from 'react'

import { attemptOrToast } from '@/components/ui/action-form'
import { Button } from '@/components/ui/button'
import { ConfirmDialog, DialogButton, FormDialog } from '@/components/ui/dialog'
import { archiveChannel, createChannel } from '@/lib/channels/actions'
import { MAX_CHANNEL } from '@/lib/channels/policy'
import { updateInbox } from '@/lib/inbox/actions'

export const useFollowing = <Shown extends boolean | null | undefined>(followed: Shown, target: { id: string } | { channel: string }) => {
  const [pending, start] = useTransition()
  const [following, show] = useOptimistic<Shown | boolean>(followed)
  const change = (action: 'follow' | 'unfollow', notice?: string) => () => {
    start(async () => {
      show(action === 'follow')
      await attemptOrToast(async () => await updateInbox({ ...target, action }), notice)
    })
  }
  return { pending, following, change }
}

export const FollowChannelButton = ({ channel, followed }: { channel: string; followed: boolean }) => {
  const { pending, following, change } = useFollowing(followed, { channel })
  return (
    <Button
      icon={following ? BellRing : Bell}
      title={following ? 'Non seguire più il canale' : 'Segui il canale in posta'}
      aria-pressed={following}
      onClick={following ? change('unfollow', 'Hai smesso di seguire il canale') : change('follow', `Ora segui #${channel}`)}
      disabled={pending}
    />
  )
}

export const ArchiveChannelButton = ({ channel }: { channel: string }) => (
  <DialogButton
    icon={Archive}
    aria-label={`Archivia #${channel}`}
    title="Archivia canale"
    dialog={
      <ConfirmDialog title={`Archiviare #${channel}?`} confirm="Archivia canale" action={async () => await archiveChannel({ channel })}>
        Il canale sarà nascosto a tutti. Gli invii programmati verranno annullati.
      </ConfirmDialog>
    }
  />
)

export const NewChannelButton = () => <DialogButton icon={Plus} className="size-7" title="Nuovo canale" dialog={<NewChannelDialog />} />

const NewChannelDialog = () => {
  const [name, setName] = useState('')
  const [isPrivate, setIsPrivate] = useState(false)
  return (
    <FormDialog title="Nuovo canale" submit="Crea canale" action={async () => await createChannel({ name, isPrivate })}>
      <label className="label">
        Nome del canale
        <input
          className="field"
          data-autofocus
          required
          maxLength={MAX_CHANNEL}
          placeholder="es. lancio-app"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
          }}
        />
      </label>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm">
        <LockKeyhole size={17} className="mt-0.5 shrink-0" />
        <span className="min-w-0 flex-1">
          <strong className="font-semibold">Canale privato</strong>
          <span className="subtle mt-1 block">{isPrivate ? 'Solo invitati e relativi agenti' : 'Visibile a tutti'}</span>
        </span>
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          checked={isPrivate}
          onChange={(event) => {
            setIsPrivate(event.target.checked)
          }}
        />
      </label>
    </FormDialog>
  )
}

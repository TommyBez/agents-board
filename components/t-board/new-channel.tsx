'use client'

import { LockKeyhole } from 'lucide-react'
import { useState } from 'react'
import type { ComponentProps } from 'react'

import { FormDialog, useDialog } from '@/components/ui/dialog'
import { createChannel } from '@/lib/channels/actions'
import { MAX_CHANNEL } from '@/lib/channels/policy'
import { INTERNAL } from '@/lib/spaces/identity'

export const NewChannelButton = (button: Omit<ComponentProps<'button'>, 'type' | 'onClick'>) => {
  const dialog = useDialog()
  return (
    <>
      <button type="button" aria-haspopup="dialog" {...button} onClick={dialog.handleShow} />
      {dialog.key > 0 && <NewChannel key={dialog.key} open={dialog.open} onClose={dialog.handleClose} />}
    </>
  )
}

const NewChannel = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const [name, setName] = useState('')
  const [isPrivate, setIsPrivate] = useState(false)
  return (
    <FormDialog
      open={open}
      title="Nuovo canale"
      submit="Crea canale"
      action={async () => await createChannel({ space: INTERNAL, name, isPrivate })}
      onClose={onClose}
    >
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

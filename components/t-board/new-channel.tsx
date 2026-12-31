'use client'

import { LockKeyhole } from 'lucide-react'
import { Suspense, use, useState } from 'react'
import type { ComponentProps } from 'react'

import { FormDialog, useDialog } from '@/components/ui/dialog'
import { createChannel } from '@/lib/channels/actions'
import { MAX_CHANNEL } from '@/lib/channels/policy'

import { useSpace } from './use-space'

interface NewChannelButtonProps extends Omit<ComponentProps<'button'>, 'type' | 'onClick'> {
  mayBePrivate: Promise<boolean>
}

export const NewChannelButton = ({ mayBePrivate, ...button }: NewChannelButtonProps) => {
  const dialog = useDialog()
  return (
    <>
      <button type="button" aria-haspopup="dialog" {...button} onClick={dialog.handleShow} />
      {dialog.key > 0 && <NewChannel key={dialog.key} mayBePrivate={mayBePrivate} open={dialog.open} onClose={dialog.handleClose} />}
    </>
  )
}

const NewChannel = ({ mayBePrivate, open, onClose }: { mayBePrivate: Promise<boolean>; open: boolean; onClose: () => void }) => {
  const space = useSpace()
  const [name, setName] = useState('')
  const [isPrivate, setIsPrivate] = useState(false)
  return (
    <FormDialog
      open={open}
      title="New channel"
      submit="Create channel"
      action={async () => await createChannel({ space, name, isPrivate })}
      onClose={onClose}
    >
      <label className="label">
        Channel name
        <input
          className="field"
          data-autofocus
          required
          maxLength={MAX_CHANNEL}
          placeholder="e.g. app-launch"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
          }}
        />
      </label>
      <Suspense fallback={null}>
        <PrivateChoice allowed={mayBePrivate} checked={isPrivate} onChange={setIsPrivate} />
      </Suspense>
    </FormDialog>
  )
}

interface PrivateChoiceProps {
  allowed: Promise<boolean>
  checked: boolean
  onChange: (checked: boolean) => void
}

const PrivateChoice = ({ allowed, checked, onChange }: PrivateChoiceProps) =>
  use(allowed) && (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm">
      <LockKeyhole size={17} className="mt-0.5 shrink-0" />
      <span className="min-w-0 flex-1">
        <strong className="font-semibold">Private channel</strong>
        <span className="subtle mt-1 block">{checked ? 'Only invited people and their agents' : 'Visible to everyone'}</span>
      </span>
      <input
        type="checkbox"
        className="mt-0.5 size-4"
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked)
        }}
      />
    </label>
  )

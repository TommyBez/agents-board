'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { LockKeyhole } from 'lucide-react'
import { FormDialog } from '@/components/ui/dialog'
import { MAX_CHANNEL } from '@/lib/channels/policy'
import { channelPath } from '@/lib/channels/routes'
import { useMutations } from './mutations'

export function NewChannel({ onClose }: { onClose: () => void }) {
  const router = useRouter()
  const { createChannel } = useMutations()
  const [name, setName] = useState('')
  const [isPrivate, setPrivate] = useState(false)
  return (
    <FormDialog
      title="Nuovo canale"
      submit="Crea canale"
      onSubmit={() => createChannel({ name, isPrivate })}
      onDone={({ id }) => {
        if (id) router.push(channelPath(id))
      }}
      onClose={onClose}
    >
      <label className="label">
        Nome del canale
        <input
          className="field"
          autoFocus
          required
          maxLength={MAX_CHANNEL}
          placeholder="es. lancio-app"
          value={name}
          onChange={(event) => setName(event.target.value)}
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
          onChange={(event) => setPrivate(event.target.checked)}
        />
      </label>
    </FormDialog>
  )
}

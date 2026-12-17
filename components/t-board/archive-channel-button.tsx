'use client'

import { useState } from 'react'
import { Archive } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/dialog'
import { useMutations } from './mutations'
import { useChannelExit } from './navigation'

export function ArchiveChannelButton({ channel }: { channel: string }) {
  const exit = useChannelExit()
  const [open, setOpen] = useState(false)
  const { archiveChannel } = useMutations()
  return (
    <>
      <button
        type="button"
        className="icon-btn"
        onClick={() => setOpen(true)}
        aria-label={`Archivia #${channel}`}
        title="Archivia canale"
        aria-haspopup="dialog"
      >
        <Archive />
      </button>
      {open && (
        <ConfirmDialog
          title={`Archiviare #${channel}?`}
          confirm="Archivia canale"
          onConfirm={() => archiveChannel({ channel })}
          onDone={exit}
          onClose={() => setOpen(false)}
        >
          Il canale sarà nascosto a tutti. Gli invii programmati verranno annullati.
        </ConfirmDialog>
      )}
    </>
  )
}

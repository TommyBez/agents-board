'use client'

import { useState } from 'react'
import { Archive } from 'lucide-react'
import { useMutations } from './mutations'
import { ConfirmDialog, useAction } from './ui'
import { useChannelExit } from './workspace-data'

export function ArchiveChannelButton({ channel }: { channel: string }) {
  const exit = useChannelExit()
  const [open, setOpen] = useState(false)
  const action = useAction()
  const { archiveChannel } = useMutations()
  return (
    <>
      <button
        type="button"
        className="icon-btn"
        onClick={() => {
          action.clear()
          setOpen(true)
        }}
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
          action={action}
          onClose={() => setOpen(false)}
          onConfirm={() =>
            action.run(
              () => archiveChannel({ channel }),
              () => {
                setOpen(false)
                exit()
              },
            )
          }
        >
          Il canale sarà nascosto a tutti. Gli invii programmati verranno annullati.
        </ConfirmDialog>
      )}
    </>
  )
}

'use client'

import { useState } from 'react'
import { Archive } from 'lucide-react'
import { archiveChannel } from '@/lib/channels/actions'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { ErrorNote, Modal, useAction } from './ui'
import { useChannelExit } from './workspace-data'

export function ArchiveChannelButton({ channel }: { channel: string }) {
  const exit = useChannelExit()
  const [open, setOpen] = useState(false)
  const { run, pending, error, clear } = useAction()
  if (channel === HOME_CHANNEL) return null
  return (
    <>
      <button
        type="button"
        className="icon-btn"
        onClick={() => {
          clear()
          setOpen(true)
        }}
        aria-label={`Archivia #${channel}`}
        title="Archivia canale"
        aria-haspopup="dialog"
      >
        <Archive />
      </button>
      {open && (
        <Modal title={`Archiviare #${channel}?`} onClose={() => setOpen(false)} busy={pending}>
          <div className="space-y-4 p-5">
            <p className="text-sm text-secondary-foreground">Il canale sarà nascosto a tutti. Gli invii programmati verranno annullati.</p>
            <ErrorNote error={error} />
            <div className="flex justify-end gap-2">
              <button type="button" className="button" disabled={pending} onClick={() => setOpen(false)}>
                Annulla
              </button>
              <button
                type="button"
                className="button danger"
                disabled={pending}
                onClick={() =>
                  run(
                    () => archiveChannel({ channel }),
                    () => {
                      setOpen(false)
                      void exit()
                    },
                  )
                }
              >
                Archivia canale
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

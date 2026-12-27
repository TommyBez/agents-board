'use client'

import { Archive } from 'lucide-react'

import { ConfirmDialog, useDialog } from '@/components/ui/dialog'
import { archiveChannel } from '@/lib/channels/actions'
import { cn } from '@/lib/utils'

import { useSpace } from './use-space'

export const ArchiveChannelButton = ({ channel, className }: { channel: string; className?: string }) => {
  const space = useSpace()
  const dialog = useDialog()
  return (
    <>
      <button
        type="button"
        className={cn('icon-btn', className)}
        onClick={dialog.handleShow}
        aria-label={`Archivia #${channel}`}
        title="Archivia canale"
        aria-haspopup="dialog"
      >
        <Archive />
      </button>
      {dialog.key > 0 && (
        <ConfirmDialog
          key={dialog.key}
          open={dialog.open}
          title={`Archiviare #${channel}?`}
          confirm="Archivia canale"
          action={async () => await archiveChannel({ space, channel, leaving: true })}
          onClose={dialog.handleClose}
        >
          Il canale sarà nascosto a tutti. Gli invii programmati verranno annullati.
        </ConfirmDialog>
      )}
    </>
  )
}

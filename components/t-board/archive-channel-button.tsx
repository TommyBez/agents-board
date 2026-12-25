'use client'

import { Archive } from 'lucide-react'

import { IconButton } from '@/components/ui/button'
import { ConfirmDialog, useDialog } from '@/components/ui/dialog'
import { archiveChannel } from '@/lib/channels/actions'

export const ArchiveChannelButton = ({ channel }: { channel: string }) => {
  const dialog = useDialog()
  return (
    <>
      <IconButton
        icon={Archive}
        onClick={dialog.handleShow}
        aria-label={`Archivia #${channel}`}
        title="Archivia canale"
        aria-haspopup="dialog"
      />
      {dialog.key > 0 && (
        <ConfirmDialog
          key={dialog.key}
          open={dialog.open}
          title={`Archiviare #${channel}?`}
          confirm="Archivia canale"
          action={async () => await archiveChannel({ channel })}
          onClose={dialog.handleClose}
        >
          Il canale sarà nascosto a tutti. Gli invii programmati verranno annullati.
        </ConfirmDialog>
      )}
    </>
  )
}

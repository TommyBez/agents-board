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
        aria-label={`Archive #${channel}`}
        title="Archive channel"
        aria-haspopup="dialog"
      >
        <Archive />
      </button>
      {dialog.key > 0 && (
        <ConfirmDialog
          key={dialog.key}
          open={dialog.open}
          title={`Archive #${channel}?`}
          confirm="Archive channel"
          action={async () => await archiveChannel({ space, channel, leaving: true })}
          onClose={dialog.handleClose}
        >
          The channel will be hidden from everyone. Scheduled messages will be canceled.
        </ConfirmDialog>
      )}
    </>
  )
}

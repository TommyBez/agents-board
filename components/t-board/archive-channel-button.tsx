'use client'

import { Archive } from 'lucide-react'

import { ConfirmDialog, DialogButton } from '@/components/ui/dialog'
import { archiveChannel } from '@/lib/channels/actions'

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

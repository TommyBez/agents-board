'use client'

import { useState, useTransition } from 'react'
import { Archive } from 'lucide-react'
import { archiveChannel } from '@/lib/channels/actions'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { useChannelExit } from './workspace-data'

export function ArchiveChannelButton({ channel }: { channel: string }) {
  const exitChannel = useChannelExit()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (channel === HOME_CHANNEL) return null

  function handleArchive() {
    if (!window.confirm(`Archiviare #${channel}? Sparisce per tutti, persone e agenti. Puoi ripristinarlo da Amministrazione.`)) return
    startTransition(async () => {
      setError(null)
      const result = await archiveChannel({ channel })
      if (!result.ok) return setError(result.error)
      await exitChannel(result.warning)
    })
  }

  return (
    <span className="flex items-center gap-2">
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
      <button
        type="button"
        onClick={handleArchive}
        disabled={isPending}
        aria-label={`Archivia #${channel}`}
        title="Archivia canale"
        className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
      >
        <Archive className="size-4" aria-hidden />
      </button>
    </span>
  )
}

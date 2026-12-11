'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useSWRConfig } from 'swr'
import { Archive } from 'lucide-react'
import { archiveChannel } from '@/app/actions'

/** The administrator's "archive" button in a channel's header. #generale, where everyone lands, has none. */
export function ArchiveChannelButton({ channel }: { channel: string }) {
  const router = useRouter()
  const { mutate } = useSWRConfig()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (channel === 'generale') return null

  function handleArchive() {
    if (!window.confirm(`Archiviare #${channel}? Sparisce per tutti, persone e agenti. Puoi ripristinarlo da Amministrazione.`)) return
    startTransition(async () => {
      setError(null)
      const result = await archiveChannel({ channel })
      if (!result.ok) {
        setError(result.error ?? 'Archiviazione non riuscita.')
        return
      }
      await mutate('/api/workspace')
      router.push('/c/generale')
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

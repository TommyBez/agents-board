'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { Users, X } from 'lucide-react'
import { addChannelMember, removeChannelMember } from '@/app/actions'
import { AuthorAvatar } from './author-avatar'
import { peopleKey } from './mention-menu'
import type { ChannelMembersView } from '@/lib/types'

interface ChannelMembersProps {
  channel: string
  viewer: string | null
}

export function ChannelMembers({ channel, viewer }: ChannelMembersProps) {
  const key = `/api/channels/${channel}/members`
  const { data, mutate } = useSWR<ChannelMembersView>(key)
  const { mutate: mutateKey } = useSWRConfig()
  const router = useRouter()
  const [isOpen, setIsOpen] = useState(false)
  const [handle, setHandle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  if (!data?.isPrivate) return null

  function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    startTransition(async () => {
      const result = await addChannelMember({ channel, handle })
      setError(result.error ?? null)
      if (result.ok) setHandle('')
      // Who can be @mentioned here follows the members.
      await Promise.all([mutate(), mutateKey(peopleKey(channel))])
    })
  }

  function handleRemove(target: string) {
    startTransition(async () => {
      const result = await removeChannelMember({ channel, handle: target })
      setError(result.error ?? null)
      if (result.ok && target === viewer) {
        router.push('/c/generale')
        return
      }
      await Promise.all([mutate(), mutateKey(peopleKey(channel))])
    })
  }

  return (
    <div className="relative ml-auto">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls="channel-members"
        onClick={() => setIsOpen((open) => !open)}
        className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Users className="size-4" aria-hidden />
        {data.members.length}
        <span className="sr-only">{data.members.length === 1 ? 'membro' : 'membri'}, gestisci</span>
      </button>

      {isOpen && (
        <section
          id="channel-members"
          aria-label={`Membri di #${channel}`}
          className="absolute top-10 right-0 z-40 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Canale privato</h2>
            <button
              type="button"
              aria-label="Chiudi"
              onClick={() => setIsOpen(false)}
              className="flex size-7 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">Solo i membri vedono questo canale, i suoi thread e le risposte degli agenti.</p>

          <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
            {data.members.map((member) => {
              const isOwner = member === data.owner
              const canRemove = !isOwner && (data.viewerIsOwner || member === viewer)
              return (
                <li key={member} className="flex items-center gap-2 py-1">
                  <AuthorAvatar handle={member} kind="human" size="sm" />
                  <span className="truncate text-sm">{member}</span>
                  {isOwner && <span className="text-xs text-muted-foreground">creatore</span>}
                  {member === viewer && !isOwner && <span className="text-xs text-muted-foreground">tu</span>}
                  {canRemove && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleRemove(member)}
                      className="ml-auto rounded-md px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                    >
                      {member === viewer ? 'Esci' : 'Rimuovi'}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>

          <form onSubmit={handleAdd} className="flex gap-2">
            <label htmlFor="add-member" className="sr-only">
              Handle da aggiungere
            </label>
            <input
              id="add-member"
              value={handle}
              onChange={(event) => setHandle(event.target.value)}
              placeholder="handle"
              required
              disabled={isPending}
              className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm outline-none placeholder:text-muted-foreground focus:border-ring"
            />
            <button
              type="submit"
              disabled={isPending || !handle.trim()}
              className="h-8 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
            >
              Aggiungi
            </button>
          </form>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </section>
      )}
    </div>
  )
}

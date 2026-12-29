'use client'

import { Plus, Search, UsersRound } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useOptimistic, useState, useTransition } from 'react'

import { Choice } from '@/components/t-board/choice'
import type { ChoiceItem } from '@/components/t-board/choice'
import type { ActiveSpaceAccess, SpaceAccess } from '@/lib/connections/choice'
import type { SpaceStatus } from '@/lib/spaces/model'
import { cn } from '@/lib/utils'

import { updateSpaceAccess } from './actions'

export interface ManagedSpace {
  spaceId: string
  spaceName: string
  spaceHref?: string
  spaceStatus: SpaceStatus
  spaceCanConnect: boolean
  access: SpaceAccess
  enabled: boolean
  live: boolean
}

export interface AvailableSpace {
  spaceId: string
  spaceName: string
}

interface SpacePermissionsProps {
  clientId: string
  canGrantWrite: boolean
  spaces: ManagedSpace[]
  availableSpaces: AvailableSpace[]
}

const inactiveStatus = ({ spaceStatus, spaceCanConnect, enabled }: ManagedSpace): string | null => {
  if (spaceStatus === 'paused') {
    return 'Spazio in pausa'
  }
  if (spaceStatus === 'archived') {
    return 'Spazio archiviato'
  }
  if (spaceStatus === 'draft') {
    return 'Spazio in bozza'
  }
  if (!spaceCanConnect) {
    return 'Collegamenti disabilitati dal gestore'
  }
  if (!enabled) {
    return 'Disabilitata dal gestore dello spazio'
  }
  return null
}

const activeCountLabel = (count: number): string => {
  if (count === 0) {
    return 'Nessuno attivo'
  }
  return count === 1 ? '1 attivo' : `${count} attivi`
}

const accessOptionTone = (selected: boolean, value: SpaceAccess): string => {
  if (!selected) {
    return 'text-muted-foreground hover:text-foreground'
  }
  return value === 'none' ? 'bg-white text-foreground shadow-sm' : 'bg-white text-primary shadow-sm'
}

const ACCESS_OPTIONS: { value: SpaceAccess; label: string }[] = [
  { value: 'none', label: 'Disabilitato' },
  { value: 'read', label: 'Solo lettura' },
  { value: 'write', label: 'Lettura e scrittura' },
]

export const SpacePermissions = ({ clientId, canGrantWrite, spaces, availableSpaces }: SpacePermissionsProps) => {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [optimisticSpaces, setOptimisticAccess] = useOptimistic(spaces, (current, update: { spaceId: string; access: SpaceAccess }) =>
    current.map((space) => (space.spaceId === update.spaceId ? { ...space, access: update.access } : space))
  )
  const [busySpace, setBusySpace] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState<{ spaceId: string; access: SpaceAccess } | null>(null)
  const [query, setQuery] = useState('')
  const [nextSpaceId, setNextSpaceId] = useState('')
  const [nextAccess, setNextAccess] = useState<ActiveSpaceAccess>('read')

  const options = canGrantWrite ? ACCESS_OPTIONS : ACCESS_OPTIONS.filter(({ value }) => value !== 'write')
  const normalized = query.trim().toLowerCase()
  const visibleSpaces = normalized
    ? optimisticSpaces.filter(({ spaceName }) => spaceName.toLowerCase().includes(normalized))
    : optimisticSpaces
  const activeCount = optimisticSpaces.filter(({ live, access }) => live && access !== 'none').length

  const applyAccess = (spaceId: string, access: SpaceAccess, resetPicker = false) => {
    setError(null)
    setRetry(null)
    setBusySpace(spaceId)
    startTransition(async () => {
      setOptimisticAccess({ spaceId, access })
      const result = await updateSpaceAccess(clientId, spaceId, access)
      setBusySpace(null)
      if (!result.ok) {
        setError(result.error)
        if (access !== 'write') {
          setRetry({ spaceId, access })
        }
        router.refresh()
        return
      }
      if (resetPicker) {
        setNextSpaceId('')
        setNextAccess('read')
      }
      router.refresh()
    })
  }

  const addableItems: ChoiceItem[] = [
    { value: '', label: 'Scegli uno spazio…' },
    ...availableSpaces.map(({ spaceId, spaceName }) => ({
      value: spaceId,
      label: spaceName,
      icon: <UsersRound className="text-muted-foreground size-3.5 shrink-0" aria-hidden />,
    })),
  ]

  const effectiveNextSpace = availableSpaces.some(({ spaceId }) => spaceId === nextSpaceId) ? nextSpaceId : ''

  return (
    <div className="mt-3 flex flex-col gap-2.5 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">Spazi autorizzati</p>
        <span className="text-muted-foreground text-xs tabular-nums">{activeCountLabel(activeCount)}</span>
      </div>

      {spaces.length > 5 && (
        <label className="focus-within:border-primary flex h-9 items-center gap-2 rounded-lg border px-2.5">
          <Search size={14} className="text-muted-foreground shrink-0" aria-hidden />
          <input
            type="search"
            aria-label="Filtra spazi autorizzati"
            placeholder="Filtra spazi…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
            }}
            className="min-w-0 flex-1 text-xs outline-none focus-visible:outline-none"
          />
        </label>
      )}

      {spaces.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {visibleSpaces.map((space) => {
            const blocked = inactiveStatus(space)
            const disabled = isPending && busySpace === space.spaceId
            return (
              <li key={space.spaceId} className="flex flex-col gap-2 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <UsersRound className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
                    {space.spaceHref === undefined ? (
                      <span className="text-sm font-medium wrap-anywhere">{space.spaceName}</span>
                    ) : (
                      <Link href={space.spaceHref} className="text-sm font-medium wrap-anywhere hover:underline">
                        {space.spaceName}
                      </Link>
                    )}
                  </div>
                  {blocked !== null && <span className="text-destructive text-xs font-medium">{blocked}</span>}
                </div>

                {blocked === null ? (
                  <fieldset className="bg-muted flex gap-1 rounded-lg p-1">
                    <legend className="sr-only">Permessi per {space.spaceName}</legend>
                    {options.map((option) => {
                      const selected = space.access === option.value
                      return (
                        <label
                          key={option.value}
                          className={cn(
                            'focus-within:outline-ring flex min-h-7 flex-1 cursor-pointer items-center justify-center rounded-md px-1.5 py-1 text-center text-[11px] leading-tight font-medium transition-colors focus-within:outline-2 sm:px-2 sm:text-xs',
                            (disabled || isPending) && 'cursor-not-allowed opacity-60',
                            accessOptionTone(selected, option.value)
                          )}
                        >
                          <input
                            type="radio"
                            name={`access-${clientId}-${space.spaceId}`}
                            value={option.value}
                            checked={selected}
                            disabled={disabled || isPending}
                            onChange={() => {
                              if (!selected) {
                                applyAccess(space.spaceId, option.value)
                              }
                            }}
                            className="sr-only"
                          />
                          {option.label}
                        </label>
                      )
                    })}
                  </fieldset>
                ) : (
                  space.access !== 'none' && (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">{space.access === 'write' ? 'Lettura e scrittura' : 'Solo lettura'}</span>
                      <button
                        type="button"
                        disabled={disabled || isPending}
                        onClick={() => {
                          applyAccess(space.spaceId, 'none')
                        }}
                        className="button small"
                      >
                        Disabilita
                      </button>
                    </div>
                  )
                )}
              </li>
            )
          })}
          {visibleSpaces.length === 0 && (
            <li className="text-muted-foreground p-2.5 text-center text-xs">Nessuno spazio corrisponde alla ricerca.</li>
          )}
        </ul>
      ) : (
        <p className="text-muted-foreground bg-muted/30 rounded-lg border border-dashed px-3 py-2.5 text-xs leading-relaxed">
          Nessuno spazio abilitato: aggiungi almeno uno spazio per consentire l’accesso.
        </p>
      )}

      {availableSpaces.length > 0 && (
        <div className="flex flex-col gap-2 pt-0.5 sm:flex-row sm:items-center">
          <Choice
            compact
            label="Aggiungi spazio"
            value={effectiveNextSpace}
            onChange={setNextSpaceId}
            items={addableItems}
            disabled={isPending}
            className="min-w-0 flex-1"
          />
          {canGrantWrite && (
            <Choice
              compact
              label="Permesso iniziale"
              value={nextAccess}
              onChange={setNextAccess}
              disabled={isPending}
              items={[
                { value: 'read', label: 'Solo lettura' },
                { value: 'write', label: 'Lettura e scrittura' },
              ]}
              className="w-full sm:w-44"
            />
          )}
          <button
            type="button"
            disabled={isPending || !effectiveNextSpace}
            onClick={() => {
              if (effectiveNextSpace) {
                applyAccess(effectiveNextSpace, canGrantWrite ? nextAccess : 'read', true)
              }
            }}
            className="button small justify-center"
          >
            <Plus className="size-3.5" aria-hidden />
            Aggiungi
          </button>
        </div>
      )}

      {error !== null && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <p className="text-destructive">{error}</p>
          {retry !== null && (
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                applyAccess(retry.spaceId, retry.access)
              }}
              className="button small"
            >
              Riprova
            </button>
          )}
        </div>
      )}
    </div>
  )
}

'use client'

import { Search } from 'lucide-react'
import { useState } from 'react'

import { FormError, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { authClient } from '@/lib/auth-client'
import type { SpaceAccess } from '@/lib/connections/choice'
import type { ConsentChoice, SpaceGrant } from '@/lib/connections/consent'
import { MCP_WRITE_SCOPE, scopeLabel } from '@/lib/connections/scopes'
import { spaceTitle } from '@/lib/spaces/model'
import type { SpaceOption } from '@/lib/spaces/model'
import { cn } from '@/lib/utils'

interface ConsentSpaceChoice extends SpaceOption {
  access: SpaceAccess
}

interface ConsentFormProps {
  choices: ConsentSpaceChoice[]
  blockedCount: number
  scopes: string[]
  canWrite: boolean
}

const selectedCountLabel = (count: number): string => {
  if (count === 0) {
    return 'Scegli almeno uno spazio'
  }
  return count === 1 ? '1 spazio selezionato' : `${count} spazi selezionati`
}

const accessOptionTone = (active: boolean, value: SpaceAccess): string => {
  if (!active) {
    return 'text-muted-foreground hover:text-foreground'
  }
  return value === 'none' ? 'text-foreground bg-white shadow-sm' : 'text-primary bg-white shadow-sm'
}

const ACCESS_OPTIONS: { value: SpaceAccess; label: string }[] = [
  { value: 'none', label: 'Disabilitato' },
  { value: 'read', label: 'Solo lettura' },
  { value: 'write', label: 'Lettura e scrittura' },
]

const initialAccess = (choices: ConsentSpaceChoice[], canWrite: boolean): Record<string, SpaceAccess> => {
  const hasExisting = choices.some(({ access }) => access !== 'none')
  const map: Record<string, SpaceAccess> = {}
  for (const choice of choices) {
    if (hasExisting) {
      map[choice.id] = choice.access === 'write' && !canWrite ? 'read' : choice.access
    } else if (choices.length === 1) {
      map[choice.id] = 'read'
    } else {
      map[choice.id] = 'none'
    }
  }
  return map
}

export const ConsentForm = ({ scopes, canWrite, choices, blockedCount }: ConsentFormProps) => {
  const [permissions, setPermissions] = useState<Record<string, SpaceAccess>>(() => initialAccess(choices, canWrite))
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState<'accept' | 'deny' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const options = canWrite ? ACCESS_OPTIONS : ACCESS_OPTIONS.filter(({ value }) => value !== 'write')
  const selected: SpaceGrant[] = choices.flatMap((choice) => {
    const access = permissions[choice.id] ?? 'none'
    return access === 'none' ? [] : [{ spaceId: choice.id, access }]
  })

  const normalized = query.trim().toLowerCase()
  const visibleChoices = normalized ? choices.filter((choice) => spaceTitle(choice).toLowerCase().includes(normalized)) : choices

  const decide = async (accept: boolean) => {
    setPending(accept ? 'accept' : 'deny')
    setError(null)
    const choice: ConsentChoice = { spaces: selected }
    const response = await authClient.oauth2
      .consent({
        accept,
        ...(accept ? { scope: scopes.join(' '), fetchOptions: { body: choice } } : {}),
      })
      .catch(() => null)
    if (response && !response.error) {
      return
    }
    setError('Non è stato possibile completare l’autorizzazione. Avvia di nuovo la connessione dall’applicazione.')
    setPending(null)
  }

  return (
    <div className="flex flex-col gap-5">
      {choices.length > 0 ? (
        <section className="flex flex-col gap-2.5 text-sm" aria-labelledby="spaces-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="spaces-title" className="font-semibold">
              Spazi e permessi
            </h2>
            <span className="text-muted-foreground text-xs tabular-nums">{selectedCountLabel(selected.length)}</span>
          </div>

          {choices.length > 5 && (
            <label className="focus-within:border-primary flex h-9 items-center gap-2 rounded-lg border px-2.5">
              <Search size={15} className="text-muted-foreground shrink-0" aria-hidden />
              <input
                type="search"
                aria-label="Cerca spazio"
                placeholder="Cerca spazio…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                }}
                className="min-w-0 flex-1 text-[13px] outline-none focus-visible:outline-none"
              />
            </label>
          )}

          <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
            {visibleChoices.map((space) => {
              const title = spaceTitle(space)
              const current = permissions[space.id] ?? 'none'
              return (
                <li key={space.id} className="flex flex-col gap-2 p-3">
                  <span className="text-sm font-medium wrap-anywhere">{title}</span>
                  <fieldset className="bg-muted flex gap-1 rounded-lg p-1">
                    <legend className="sr-only">Permessi per {title}</legend>
                    {options.map((option) => {
                      const active = current === option.value
                      return (
                        <label
                          key={option.value}
                          className={cn(
                            'focus-within:outline-ring flex min-h-8 flex-1 cursor-pointer items-center justify-center rounded-md px-1.5 py-1 text-center text-[11px] leading-tight font-medium transition-colors focus-within:outline-2 sm:px-2 sm:text-xs',
                            pending !== null && 'cursor-not-allowed opacity-60',
                            accessOptionTone(active, option.value)
                          )}
                        >
                          <input
                            type="radio"
                            name={`consent-${space.id}`}
                            value={option.value}
                            checked={active}
                            disabled={pending !== null}
                            onChange={() => {
                              setPermissions((prev) => ({ ...prev, [space.id]: option.value }))
                            }}
                            className="sr-only"
                          />
                          {option.label}
                        </label>
                      )
                    })}
                  </fieldset>
                </li>
              )
            })}
            {visibleChoices.length === 0 && <li className="text-muted-foreground p-3 text-center text-xs">Nessuno spazio trovato.</li>}
          </ul>

          <p className="text-muted-foreground text-xs leading-relaxed">
            Potrai aggiungere spazi o modificare questi permessi in qualsiasi momento da I miei agenti.
          </p>
        </section>
      ) : (
        <p role="alert" className="bg-muted rounded-md p-3 text-sm">
          {blockedCount > 0
            ? 'Collegamento disabilitato dal gestore. Contatta il gestore dello spazio.'
            : 'Nessuno spazio abilitato. Apri l’invito o contatta il gestore.'}
        </p>
      )}

      {selected.length > 0 && (
        <section aria-labelledby="scopes-title" className="flex flex-col gap-2">
          <h2 id="scopes-title" className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            Negli spazi abilitati potrà
          </h2>
          <ul className="text-muted-foreground flex flex-col gap-1.5 text-xs leading-relaxed">
            {scopes
              .filter((scope) => scope !== MCP_WRITE_SCOPE || selected.some(({ access }) => access === 'write'))
              .map((scope) => (
                <li key={scope} className="flex gap-2">
                  <span aria-hidden className="bg-primary mt-1.5 size-1.5 shrink-0 rounded-full" />
                  <span>{scopeLabel(scope)}</span>
                </li>
              ))}
          </ul>
        </section>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={() => {
            void decide(false)
          }}
          disabled={pending !== null}
          className="hover:bg-muted focus-visible:outline-ring inline-flex h-10 items-center justify-center rounded-md border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
        >
          {pending === 'deny' ? 'Rifiuto…' : 'Rifiuta'}
        </button>
        <button
          type="button"
          onClick={() => {
            void decide(true)
          }}
          disabled={pending !== null || !scopes.length || selected.length === 0}
          className={PRIMARY_BUTTON}
        >
          {pending === 'accept' ? 'Autorizzo…' : 'Autorizza'}
        </button>
      </div>

      <FormError message={error} />
    </div>
  )
}

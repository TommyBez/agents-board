'use client'

import { useState } from 'react'

import { FormError, FIELD_CLASS, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { authClient } from '@/lib/auth-client'
import { MAX_PURPOSE } from '@/lib/connections/choice'
import type { ConsentChoice } from '@/lib/connections/consent'
import { scopeLabel } from '@/lib/connections/scopes'
import { isShared } from '@/lib/spaces/identity'
import { spaceTitle } from '@/lib/spaces/model'
import type { SpaceOption } from '@/lib/spaces/model'

interface ConsentFormProps {
  choices: SpaceOption[]
  purpose?: string
  pinned: boolean
  scopes: string[]
  writeScope: string | null
}

export const ConsentForm = ({ scopes, writeScope, choices, purpose: initialPurpose, pinned }: ConsentFormProps) => {
  const [spaceId, setSpaceId] = useState(choices.length === 1 ? choices[0].id : '')
  const [purpose, setPurpose] = useState(initialPurpose ?? '')
  const shared = !!spaceId && isShared(spaceId)
  const [allowWrite, setAllowWrite] = useState(false)
  const [pending, setPending] = useState<'accept' | 'deny' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const granted = scopes.filter((scope) => allowWrite || scope !== writeScope)

  const decide = async (accept: boolean) => {
    setPending(accept ? 'accept' : 'deny')
    setError(null)
    const choice: ConsentChoice = { spaceId, purpose: shared ? purpose : '' }
    const response = await authClient.oauth2
      .consent({
        accept,
        ...(accept ? { scope: granted.join(' '), fetchOptions: { body: choice } } : {}),
      })
      .catch(() => null)
    if (response && !response.error) {
      return
    }
    setError('Non è stato possibile completare l’autorizzazione. Avvia di nuovo la connessione dall’applicazione.')
    setPending(null)
  }

  return (
    <div className="flex flex-col gap-4">
      {choices.length ? (
        <section className="flex flex-col gap-2 text-sm" aria-label="Destinazione">
          <label htmlFor="space" className="font-semibold">
            Spazio autorizzato
          </label>
          {choices.length > 1 ? (
            <select
              id="space"
              required
              disabled={!!pending}
              value={spaceId}
              className={FIELD_CLASS}
              onChange={(event) => {
                setSpaceId(event.target.value)
                setAllowWrite(false)
                setPurpose('')
              }}
            >
              <option value="">Scegli uno spazio</option>
              {choices.map((space) => (
                <option key={space.id} value={space.id}>
                  {spaceTitle(space)}
                </option>
              ))}
            </select>
          ) : (
            <strong className="wrap-anywhere">{spaceTitle(choices[0])}</strong>
          )}
          {shared && (
            <>
              <label htmlFor="agent-purpose" className="font-medium">
                Ruolo dell’agente
              </label>
              <input
                id="agent-purpose"
                required
                maxLength={MAX_PURPOSE}
                className={FIELD_CLASS}
                value={purpose}
                disabled={!!pending}
                placeholder="Controlla testi e allegati"
                onChange={(event) => {
                  setPurpose(event.target.value)
                }}
              />
              <p className="text-muted-foreground text-xs">Visibile ai partecipanti.</p>
            </>
          )}
          <p className="text-muted-foreground text-xs">Solo in questo spazio, fino alla revoca in Agenti collegati.</p>
        </section>
      ) : (
        <p role="alert" className="bg-muted rounded-md p-3 text-sm">
          {pinned
            ? 'Collegamento inattivo. Avviane uno nuovo dall’app.'
            : 'Nessuno spazio abilitato. Apri l’invito o contatta il referente.'}
        </p>
      )}
      {spaceId && (
        <section aria-labelledby="scopes-title" className="flex flex-col gap-2">
          <h2 id="scopes-title" className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
            Potrà
          </h2>
          <ul className="flex flex-col gap-1.5 text-sm leading-relaxed">
            {scopes
              .filter((scope) => scope !== writeScope)
              .map((scope) => (
                <li key={scope} className="flex gap-2">
                  <span aria-hidden className="bg-primary mt-2 size-1.5 shrink-0 rounded-full" />
                  {scopeLabel(scope, shared)}
                </li>
              ))}
          </ul>
          {writeScope && (
            <label className="flex items-start gap-2 rounded-md border p-3 text-sm leading-relaxed">
              <input
                type="checkbox"
                checked={allowWrite}
                onChange={(event) => {
                  setAllowWrite(event.target.checked)
                }}
                disabled={pending !== null}
                className="accent-primary mt-1 size-4 shrink-0"
              />
              <span>
                <strong className="block font-medium">Consenti anche la scrittura</strong>
                {scopeLabel(writeScope, shared)}
              </span>
            </label>
          )}
        </section>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={async () => {
            await decide(false)
          }}
          disabled={pending !== null}
          className="hover:bg-muted focus-visible:outline-ring inline-flex h-10 items-center justify-center rounded-md border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
        >
          {pending === 'deny' ? 'Rifiuto…' : 'Rifiuta'}
        </button>
        <button
          type="button"
          onClick={async () => {
            await decide(true)
          }}
          disabled={pending !== null || !granted.length || !spaceId || (shared && !purpose.trim())}
          className={PRIMARY_BUTTON}
        >
          {pending === 'accept' ? 'Autorizzo…' : 'Autorizza'}
        </button>
      </div>

      <FormError message={error} />
    </div>
  )
}

'use client'

import { useState } from 'react'
import { authClient } from '@/lib/auth-client'

interface ConsentFormProps {
  scopes: { scope: string; label: string }[]
  /** The write scope, when requested: the person may grant read-only access instead. */
  writeScope: string | null
}

export function ConsentForm({ scopes, writeScope }: ConsentFormProps) {
  const [allowWrite, setAllowWrite] = useState(true)
  const [pending, setPending] = useState<'accept' | 'deny' | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The client plugin adds the signed query to the request and follows the redirect it answers.
  async function decide(accept: boolean) {
    setPending(accept ? 'accept' : 'deny')
    setError(null)
    const granted = scopes.map(({ scope }) => scope).filter((scope) => allowWrite || scope !== writeScope)
    const { error: failure } = await authClient.oauth2.consent({ accept, ...(accept ? { scope: granted.join(' ') } : {}) })
    if (failure) {
      console.error('Consent failed:', failure)
      setError('Non è stato possibile completare l’autorizzazione. Avvia di nuovo la connessione dall’applicazione.')
      setPending(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="scopes-title" className="flex flex-col gap-2">
        <h2 id="scopes-title" className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Potrà
        </h2>
        <ul className="flex flex-col gap-1.5 text-sm leading-relaxed">
          {scopes
            .filter(({ scope }) => scope !== writeScope)
            .map(({ scope, label }) => (
              <li key={scope} className="flex gap-2">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                {label}
              </li>
            ))}
        </ul>
        {writeScope && (
          <label className="flex items-start gap-2 rounded-md border p-3 text-sm leading-relaxed">
            <input
              type="checkbox"
              checked={allowWrite}
              onChange={(event) => setAllowWrite(event.target.checked)}
              disabled={pending !== null}
              className="mt-1 size-4 shrink-0 accent-primary"
            />
            <span>{scopes.find(({ scope }) => scope === writeScope)?.label}</span>
          </label>
        )}
      </section>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={() => decide(false)}
          disabled={pending !== null}
          className="inline-flex h-10 items-center justify-center rounded-md border px-4 text-sm font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
        >
          {pending === 'deny' ? 'Rifiuto…' : 'Rifiuta'}
        </button>
        <button
          type="button"
          onClick={() => decide(true)}
          disabled={pending !== null}
          className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
        >
          {pending === 'accept' ? 'Autorizzo…' : 'Autorizza'}
        </button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

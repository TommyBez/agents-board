'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { authClient } from '@/lib/auth-client'
import { LINK_CLASS } from './form-ui'

export const CONTINUE_FAILED = 'Non è stato possibile riprendere l’autorizzazione: potrebbe essere scaduta. Avvia di nuovo la connessione dall’applicazione.'

/**
 * Resumes the OAuth authorization this page's signed query belongs to: the auth client adds the
 * query to the request, the server runs the authorization again and answers with the next step
 * (consent, or the client's redirect), which the auth client navigates to.
 */
export async function continueAuthorization(): Promise<boolean> {
  try {
    const { data, error } = await authClient.oauth2.continue({ created: true })
    return !error && Boolean(data?.url)
  } catch {
    return false
  }
}

/** For a person who is already onboarded and lands on /onboarding during an authorization. */
export function ContinueAuthorization() {
  const [failed, setFailed] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    continueAuthorization().then((ok) => setFailed(!ok))
  }, [])

  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3 text-sm leading-relaxed">
      {failed ? (
        <>
          <p className="text-destructive">{CONTINUE_FAILED}</p>
          <Link href="/c/generale" className={LINK_CLASS}>
            Vai alla bacheca
          </Link>
        </>
      ) : (
        <p>Ti riportiamo all’autorizzazione dell’agente…</p>
      )}
    </div>
  )
}

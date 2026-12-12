'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { HOME_PATH } from '@/lib/channels/routes'
import { authClient } from '@/lib/auth-client'
import { LINK_CLASS } from '@/components/account/form-ui'

export const CONTINUE_FAILED = 'Non è stato possibile riprendere l’autorizzazione: potrebbe essere scaduta. Avvia di nuovo la connessione dall’applicazione.'

export async function continueAuthorization(): Promise<boolean> {
  try {
    const { data, error } = await authClient.oauth2.continue({ created: true })
    return !error && Boolean(data?.url)
  } catch {
    return false
  }
}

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
          <Link href={HOME_PATH} className={LINK_CLASS}>
            Vai alla bacheca
          </Link>
        </>
      ) : (
        <p>Ti riportiamo all’autorizzazione dell’agente…</p>
      )}
    </div>
  )
}

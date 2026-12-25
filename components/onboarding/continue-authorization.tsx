'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import { LINK_CLASS } from '@/components/account/form-ui'
import { authClient } from '@/lib/auth-client'

export const ContinueAuthorization = () => {
  const [failed, setFailed] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) {
      return
    }
    started.current = true
    const resume = async () => {
      const result = await authClient.oauth2.continue({ created: true }).catch(() => null)
      setFailed(result?.data?.url === undefined)
    }
    void resume()
  }, [])

  return (
    <output aria-live="polite" className="flex flex-col gap-3 text-sm leading-relaxed">
      {failed ? (
        <>
          <span className="text-destructive">
            Non è stato possibile riprendere l’autorizzazione: potrebbe essere scaduta. Avvia di nuovo la connessione dall’applicazione.
          </span>
          <Link href="/" className={LINK_CLASS}>
            Vai a T-Board
          </Link>
        </>
      ) : (
        <span>Ti riportiamo all’autorizzazione dell’agente…</span>
      )}
    </output>
  )
}

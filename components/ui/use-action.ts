'use client'

import { useState, useTransition } from 'react'
import { unstable_rethrow } from 'next/navigation'
import { toast } from '@ui-sdk/react/toast'
import type { ActionResult } from '@/lib/action-result'

export type ActionDone = (result: Extract<ActionResult, { ok: true }>) => void

export function useAction() {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  function run(action: () => Promise<ActionResult>, done?: ActionDone) {
    if (pending) return
    setError(null)
    start(async () => {
      try {
        const result = await action()
        if (!result.ok) {
          setError(result.error)
          return
        }
        if (result.warning) toast(result.warning)
        done?.(result)
      } catch (error) {
        unstable_rethrow(error)
        setError('Connessione interrotta. Verifica gli aggiornamenti prima di riprovare.')
      }
    })
  }
  return { pending, error, run, clear: () => setError(null) }
}

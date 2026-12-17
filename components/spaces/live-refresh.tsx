'use client'

import { useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useRef, useTransition, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { useBoardActivity } from '@/components/use-board-activity'

const OfflineContext = createContext(false)
const HoldContext = createContext<(() => () => void) | null>(null)

export function useRefreshHold(busy: boolean) {
  const hold = useContext(HoldContext)
  useEffect(() => (busy ? hold?.() : undefined), [busy, hold])
}

export function LiveRefresh({ space, children }: { space: string; children: ReactNode }) {
  const router = useRouter()
  const holds = useRef(0)
  const changed = useCallback(() => {
    if (!holds.current) router.refresh()
  }, [router])
  const hold = useCallback(() => {
    holds.current += 1
    return () => {
      holds.current -= 1
    }
  }, [])
  const offline = useBoardActivity(changed, space) === 'offline'
  return (
    <HoldContext value={hold}>
      <OfflineContext value={offline}>{children}</OfflineContext>
    </HoldContext>
  )
}

export function RefreshButton() {
  const router = useRouter()
  const [refreshing, refresh] = useTransition()
  return (
    <>
      {useContext(OfflineContext) && (
        <span role="status" className="text-xs font-medium text-amber-900">
          Aggiornamenti in pausa
        </span>
      )}
      <button aria-label="Aggiorna attività" className="icon-btn" type="button" onClick={() => refresh(() => router.refresh())}>
        <RefreshCw className={refreshing ? 'animate-spin' : ''} />
      </button>
    </>
  )
}

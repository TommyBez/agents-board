'use client'

import { useEffect } from 'react'
import { markThreadSeen } from '@/lib/spaces/actions'

export function MarkSeen({ space, thread, revision }: { space: string; thread: string; revision: string }) {
  useEffect(() => {
    function mark() {
      if (document.visibilityState === 'visible') void markThreadSeen({ space, thread, revision }).catch(() => undefined)
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [space, thread, revision])
  return null
}

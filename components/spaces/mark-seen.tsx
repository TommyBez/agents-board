'use client'

import { useEffect } from 'react'

import { markThreadSeen } from '@/lib/spaces/actions'

export const MarkSeen = ({ space, thread, revision }: { space: string; thread: string; revision: string }) => {
  useEffect(() => {
    const mark = () => {
      if (document.visibilityState === 'visible') {
        void markThreadSeen({ space, thread, revision }).catch(() => null)
      }
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => {
      document.removeEventListener('visibilitychange', mark)
    }
  }, [space, thread, revision])
  return null
}

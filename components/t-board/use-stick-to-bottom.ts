'use client'

import { useMemo, useRef, type UIEvent } from 'react'

const NEAR_BOTTOM = 72

export function useStickToBottom(initial: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const following = useRef(initial)
  return useMemo(() => {
    function settle() {
      if (following.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight
    }
    return {
      ref,
      isFollowing: () => following.current,
      follow() {
        following.current = true
        settle()
      },
      settle,
      onScroll(event: UIEvent<HTMLElement>) {
        const el = event.currentTarget
        following.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM
      },
    }
  }, [])
}

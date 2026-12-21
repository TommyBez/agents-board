import { useMemo, useRef } from 'react'
import type { UIEvent } from 'react'

const NEAR_BOTTOM = 72

export const useStickToBottom = (initial: boolean) => {
  const ref = useRef<HTMLDivElement>(null)
  const following = useRef(initial)
  return useMemo(() => {
    const settle = () => {
      if (following.current && ref.current) {
        ref.current.scrollTop = ref.current.scrollHeight
      }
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

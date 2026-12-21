import { useMemo, useRef } from 'react'
import type { UIEvent } from 'react'

const NEAR_BOTTOM = 72

interface HeldPosition {
  pages: number
  top: number
  height: number
}

export const useStickToBottom = (initial: boolean) => {
  const ref = useRef<HTMLDivElement>(null)
  const following = useRef(initial)
  const held = useRef<HeldPosition | null>(null)
  return useMemo(() => {
    const settle = () => {
      if (following.current && ref.current) {
        ref.current.scrollTop = ref.current.scrollHeight
      }
    }
    return {
      ref,
      isFollowing: () => following.current,
      follow: () => {
        following.current = true
        settle()
      },
      settle,
      holdPosition: (pages: number) => {
        if (ref.current) {
          held.current = { pages, top: ref.current.scrollTop, height: ref.current.scrollHeight }
        }
      },
      restorePosition: (pages: number) => {
        if (!ref.current || !held.current || held.current.pages === pages) {
          return
        }
        ref.current.scrollTop = held.current.top + (ref.current.scrollHeight - held.current.height)
        held.current = null
      },
      handleScroll: (event: UIEvent<HTMLElement>) => {
        const el = event.currentTarget
        following.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM
      },
    }
  }, [])
}

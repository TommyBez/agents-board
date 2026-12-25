import { useMemo, useRef } from 'react'
import type { UIEvent } from 'react'

const NEAR_BOTTOM = 72

export const useStickToBottom = (initial: boolean) => {
  const ref = useRef<HTMLDivElement>(null)
  const following = useRef(initial)
  const held = useRef<{ pages: number; below: number } | null>(null)
  return useMemo(() => {
    const settle = (follow = false) => {
      following.current ||= follow
      if (following.current && ref.current) {
        ref.current.scrollTop = ref.current.scrollHeight
      }
    }
    return {
      ref,
      isFollowing: () => following.current,
      settle,
      handleFollow: () => {
        settle(true)
      },
      reveal: (id: string) => {
        ref.current?.querySelector(`[data-message-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' })
      },
      holdPosition: (pages: number) => {
        held.current = ref.current && { pages, below: ref.current.scrollHeight - ref.current.scrollTop }
      },
      restorePosition: (pages: number) => {
        if (ref.current && held.current && held.current.pages !== pages) {
          ref.current.scrollTop = ref.current.scrollHeight - held.current.below
          held.current = null
        }
      },
      handleScroll: ({ currentTarget: list }: UIEvent<HTMLElement>) => {
        following.current = list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_BOTTOM
      },
    }
  }, [])
}

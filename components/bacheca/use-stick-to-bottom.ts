'use client'

import { useMemo, useRef, type UIEvent } from 'react'

const NEAR_BOTTOM = 72

/** Keeps a message list at its newest message while the viewer stays near the bottom. */
export function useStickToBottom(initial: boolean) {
  const scroller = useRef<HTMLDivElement>(null)
  const stuck = useRef(initial)
  return useMemo(() => {
    const bottom = () => {
      if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
    }
    return {
      scroller,
      stuck,
      onScroll(event: UIEvent<HTMLElement>) {
        const el = event.currentTarget
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM
      },
      follow() {
        if (stuck.current) bottom()
      },
      toBottom() {
        stuck.current = true
        bottom()
      },
    }
  }, [])
}

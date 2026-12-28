'use client'

import { startTransition, useEffect, useEffectEvent, useRef } from 'react'

import { updateInbox } from '@/lib/inbox/actions'

import { keptUnread, notifyInbox } from './kept-unread'
import { useSpace } from './use-space'

const markOpened = async (space: string, id: string, unread: Promise<boolean>) => {
  if ((await unread) && !keptUnread.has(id)) {
    startTransition(async () => {
      const result = await updateInbox({ space, action: 'read', id }).catch(() => null)
      if (result?.ok === true) {
        notifyInbox({ type: 'read', id })
      }
    })
  }
}

export const MarkRead = ({ id, unread }: { id: string; unread: Promise<boolean> }) => {
  const space = useSpace()
  const handled = useRef<Promise<boolean> | null>(null)
  const markOnOpen = useEffectEvent(() => {
    if (handled.current !== unread) {
      handled.current = unread
      markOpened(space, id, unread).catch(() => null)
    }
  })
  useEffect(() => {
    markOnOpen()
  }, [])
  return null
}

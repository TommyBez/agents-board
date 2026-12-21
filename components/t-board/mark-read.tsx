'use client'

import { startTransition, useEffect, useEffectEvent, useRef } from 'react'

import { updateInbox } from '@/lib/inbox/actions'

import { keptUnread } from './kept-unread'

const markOpened = async (id: string, unread: Promise<boolean>) => {
  if ((await unread) && !keptUnread.has(id)) {
    startTransition(() => {
      updateInbox({ action: 'read', id }).catch(() => null)
    })
  }
}

export const MarkRead = ({ id, unread }: { id: string; unread: Promise<boolean> }) => {
  const handled = useRef<Promise<boolean> | null>(null)
  const markOnOpen = useEffectEvent(() => {
    if (handled.current !== unread) {
      handled.current = unread
      markOpened(id, unread).catch(() => null)
    }
  })
  useEffect(() => {
    markOnOpen()
  }, [])
  return null
}

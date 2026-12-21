'use client'

import { startTransition, useEffect, useRef } from 'react'

import { updateInbox } from '@/lib/inbox/actions'

export const MarkRead = ({ id, unread }: { id: string; unread: boolean }) => {
  const toMark = useRef(unread)
  useEffect(() => {
    if (!toMark.current) {
      return
    }
    toMark.current = false
    startTransition(() => {
      updateInbox({ action: 'read', id }).catch(() => null)
    })
  }, [id])
  return null
}

'use client'

import { startTransition, useEffect, useRef, useState } from 'react'
import { updateInbox } from '@/lib/inbox/actions'

export function MarkRead({ id, unread }: { id: string; unread: boolean }) {
  const [openedUnread] = useState(unread)
  const marked = useRef(false)
  useEffect(() => {
    if (!openedUnread || marked.current) return
    marked.current = true
    startTransition(() => void updateInbox({ action: 'read', id }).catch(() => undefined))
  }, [id, openedUnread])
  return null
}

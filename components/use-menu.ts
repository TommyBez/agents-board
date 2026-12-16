'use client'

import { useLayoutEffect, useState } from 'react'

export function useMenu() {
  const [open, onOpenChange] = useState(false)
  useLayoutEffect(() => () => onOpenChange(false), [])
  return { popover: { open, onOpenChange }, close: () => onOpenChange(false) }
}

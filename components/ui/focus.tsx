'use client'

import type { ReactNode } from 'react'

export const focusOnMount = (element: HTMLElement | null) => {
  element?.focus()
}

export const FocusedTitle = ({ children }: { children: ReactNode }) => (
  <span ref={focusOnMount} tabIndex={-1} className="outline-none">
    {children}
  </span>
)

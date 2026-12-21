import { useLayoutEffect, useState } from 'react'

export const useMenu = () => {
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => () => setOpen(false), [])
  return { popover: { open, onOpenChange: setOpen }, close: () => setOpen(false) }
}

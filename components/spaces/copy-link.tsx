'use client'

import { Copy } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { copyText } from '@/components/ui/copy'

export const CopyLink = ({ path }: { path: string }) => {
  const [notice, setNotice] = useState('')
  const copy = async () => {
    const { href } = new URL(path, window.location.origin)
    setNotice((await copyText(href)) ? 'Copiato' : href)
  }
  return (
    <div className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs">
      <Button
        icon={Copy}
        label="Copia link"
        className="small"
        onClick={() => {
          void copy()
        }}
      />
      <output className="wrap-anywhere select-all">{notice}</output>
    </div>
  )
}

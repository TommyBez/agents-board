'use client'

import { useState } from 'react'
import { Copy } from 'lucide-react'
import { copyText } from '@/components/ui/copy'

export function CopyLink({ path }: { path: string }) {
  const [notice, setNotice] = useState('')
  async function copy() {
    const href = new URL(path, window.location.origin).href
    setNotice((await copyText(href)) ? 'Copiato' : href)
  }
  return (
    <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      <button className="button small" type="button" onClick={copy}>
        <Copy aria-hidden />
        Copia link
      </button>
      <span role="status" className="wrap-anywhere select-all">
        {notice}
      </span>
    </div>
  )
}

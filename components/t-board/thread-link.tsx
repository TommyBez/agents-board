'use client'

import { X } from 'lucide-react'
import Link from 'next/link'
import { useParams, usePathname, useRouter } from 'next/navigation'
import type { ComponentProps } from 'react'

import { useDialogState } from '@/components/ui/dialog'
import { pagedPath, THREAD_SEGMENT, threadIn } from '@/lib/channels/routes'
import type { ThreadJump } from '@/lib/channels/routes'

import { closeNavigation } from './sidebar-nav'

export const keptUnread = new Set<string>()

export const useOpenThread = () => useParams<{ id?: string }>().id

export const useView = () => {
  const path = usePathname()
  return useOpenThread() === undefined ? path : path.slice(0, path.lastIndexOf(`/${THREAD_SEGMENT}/`))
}

export const useLeaveDialog = () => {
  const { handleClose } = useDialogState()
  const router = useRouter()
  return (href: string | undefined, scroll = true) =>
    () => {
      handleClose()
      closeNavigation()
      if (href !== undefined) {
        router.push(href, { scroll })
      }
    }
}

interface ThreadLinkProps extends Omit<ComponentProps<typeof Link>, 'href' | 'scroll' | 'onClick'> {
  id: string
  jump?: ThreadJump
}

export const ThreadLink = ({ id, jump, ...props }: ThreadLinkProps) => (
  <Link
    {...props}
    href={threadIn(useView(), id, jump)}
    scroll={false}
    data-thread-link={id}
    aria-current={useOpenThread() === id ? 'true' : undefined}
    onClick={() => {
      keptUnread.delete(id)
    }}
  />
)

export const CloseLink = ({ pages }: { pages?: number }) => (
  <Link
    href={pagedPath(useView(), pages)}
    replace
    scroll={false}
    className="icon-btn"
    aria-label="Chiudi conversazione"
    title="Chiudi (Esc)"
  >
    <X className="size-[18px]" />
  </Link>
)

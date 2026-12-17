'use client'

import type { ReactNode } from 'react'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu'
import { toast, Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle } from '@ui-sdk/react/toast'
import { X, type LucideIcon } from 'lucide-react'
import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { copyText } from '@/components/ui/copy'
import { ErrorNote } from '@/components/ui/error-note'
import { cn } from '@/lib/utils'

export async function copyWithNotice(text: string, done: string, failed: string) {
  toast((await copyText(text)) ? done : failed)
}

export function copyLink(path: string) {
  return copyWithNotice(new URL(path, window.location.origin).href, 'Link copiato', 'Copia del link non riuscita.')
}

export function Notifications() {
  return (
    <ToastRegion
      align="center"
      side="top"
      maxVisible={2}
      className="pointer-events-none fixed top-3 left-1/2 z-[100] flex w-max max-w-[calc(100vw-24px)] [&_ol]:space-y-2 -translate-x-1/2 flex-col items-center gap-1.5 sm:max-w-[410px]"
    >
      {() => (
        <Toast className="pointer-events-none flex max-w-full items-center gap-2 rounded-xl bg-foreground py-2 pr-2 pl-4 text-sm text-white shadow-lg">
          <div className="min-w-0 flex-1">
            <ToastTitle className="font-medium" />
            <ToastDescription className="text-white/75" />
          </div>
          <ToastAction className="pointer-events-auto rounded px-2 py-1 font-semibold text-[#c5f58b] hover:bg-white/10 empty:hidden" />
          <ToastClose
            className="pointer-events-auto grid size-7 place-items-center rounded text-white/75 hover:bg-white/10"
            aria-label="Chiudi notifica"
          >
            <X size={15} />
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  )
}

interface Option {
  title: string
  icon?: LucideIcon
  run: () => void
  danger?: boolean
}

export function Options({
  title,
  children,
  items,
  disabled,
  header,
}: {
  title: string
  children: ReactNode
  items: (Option | false | null | undefined)[]
  header?: ReactNode
  disabled?: boolean
}) {
  return (
    <Menu>
      <MenuTrigger aria-label={title} title={title} disabled={disabled} className="icon-btn">
        {children}
      </MenuTrigger>
      <MenuContent className="surface menu" align="end" sideOffset={5} collisionPadding={8}>
        {header}
        {items.map(
          (item) =>
            item && (
              <MenuItem
                key={item.title}
                value={item.title}
                onSelect={item.run}
                className={cn('menu-item', item.danger && 'text-destructive')}
              >
                {item.icon && <item.icon />}
                {item.title}
              </MenuItem>
            ),
        )}
      </MenuContent>
    </Menu>
  )
}

export function Empty({
  icon: Icon,
  title,
  action,
}: {
  icon: LucideIcon
  title: string
  action?: ReactNode
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 p-6 text-center">
      <div className="mb-2 grid size-12 place-items-center rounded-2xl bg-accent text-primary">
        <Icon size={23} strokeWidth={1.7} />
      </div>
      <h2 className="text-lg font-semibold tracking-tight text-balance">{title}</h2>
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function More({
  list,
  label = 'Carica altri',
}: {
  list: { more: boolean; loadingMore: boolean; next: () => void; failed: boolean; retry: () => void }
  label?: string
}) {
  if (list.failed) return <ErrorNote error="Aggiornamento non riuscito." retry={list.retry} />
  return list.more ? (
    <>
      <button type="button" className="button small mx-auto my-2 flex" onClick={list.next} disabled={list.loadingMore}>
        {label}
      </button>
      {list.loadingMore && (
        <SkeletonStatus className="space-y-2.5 px-4 py-3">
          <Skeleton className="w-2/3" />
          <Skeleton className="w-1/2" />
        </SkeletonStatus>
      )}
    </>
  ) : null
}

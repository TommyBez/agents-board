import type { ReactNode } from 'react'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu'
import { toast } from '@ui-sdk/react/toast'
import type { LucideIcon } from 'lucide-react'
import { copyText } from '@/components/ui/copy'
import { cn } from '@/lib/utils'

export async function copyWithNotice(text: string, done: string, failed: string) {
  toast((await copyText(text)) ? done : failed)
}

export function copyLink(path: string) {
  return copyWithNotice(new URL(path, window.location.origin).href, 'Link copiato', 'Copia del link non riuscita.')
}

interface Option {
  title: string
  icon?: LucideIcon
  run: () => void
  danger?: boolean
  className?: string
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
                className={cn('menu-item', item.danger && 'text-destructive', item.className)}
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

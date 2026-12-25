'use client'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu'
import { toast } from '@ui-sdk/react/toast'
import { Ellipsis, Link2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { copyText } from '@/components/ui/copy'
import { cn } from '@/lib/utils'

export const copyWithNotice = async (text: string, done: string, failed: string) => {
  toast((await copyText(text)) ? done : failed)
}

export const copyLink = (path: string) => () => {
  void copyWithNotice(new URL(path, window.location.origin).href, 'Link copiato', 'Copia del link non riuscita.')
}

export const CopyLinkButton = ({ href, label }: { href: string; label: string }) => (
  <Button icon={Link2} title={label} onClick={copyLink(href)} />
)

interface OptionsProps {
  icon?: LucideIcon
  title: string
  items: ({ title: string; icon: LucideIcon; handleSelect: () => void; danger?: boolean; className?: string } | false)[]
  header?: ReactNode
  disabled?: boolean
}

export const Options = ({ icon: Icon = Ellipsis, title, items, header, disabled }: OptionsProps) => (
  <Menu>
    <MenuTrigger aria-label={title} title={title} disabled={disabled} className="icon-btn">
      <Icon />
    </MenuTrigger>
    <MenuContent className="surface menu" align="end" sideOffset={5} collisionPadding={8}>
      {header}
      {items.map(
        (item) =>
          item !== false && (
            <MenuItem
              key={item.title}
              value={item.title}
              onSelect={item.handleSelect}
              className={cn('menu-item', item.danger === true && 'text-destructive', item.className)}
            >
              <item.icon />
              {item.title}
            </MenuItem>
          )
      )}
    </MenuContent>
  </Menu>
)

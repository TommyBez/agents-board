import type { ReactNode } from 'react'

import { Avatar } from '@/components/ui/avatar'
import type { AvatarProps } from '@/components/ui/avatar'

interface PersonLineProps {
  person: Pick<AvatarProps, 'handle' | 'kind' | 'name'>
  size?: AvatarProps['size']
  aside?: string
  detail?: string
  children?: ReactNode
}

export const PersonLine = ({ person, size, aside, detail = '', children }: PersonLineProps) => (
  <div className="flex min-w-0 items-start gap-3">
    <Avatar {...person} size={size} />
    <div className="text-muted-foreground min-w-0 flex-1 text-[13px] leading-relaxed">
      <p>
        <strong className="text-foreground text-sm font-semibold">{person.name}</strong>
        {aside !== undefined && ` · ${aside}`}
      </p>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  </div>
)

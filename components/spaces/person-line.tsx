import type { ReactNode } from 'react'
import { Avatar, type AvatarProps } from '@/components/ui/avatar'

interface PersonLineProps {
  person: Pick<AvatarProps, 'handle' | 'kind' | 'name'>
  size?: AvatarProps['size']
  aside?: string | false
  detail?: string
  children?: ReactNode
}

export function PersonLine({ person: { handle, kind, name }, size, aside, detail, children }: PersonLineProps) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Avatar handle={handle} kind={kind} name={name} size={size} />
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-muted-foreground">
        <p>
          <strong className="text-sm font-semibold text-foreground">{name}</strong>
          {aside && ` · ${aside}`}
        </p>
        {detail && <p>{detail}</p>}
        {children}
      </div>
    </div>
  )
}

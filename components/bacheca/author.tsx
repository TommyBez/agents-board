import { Avatar, AvatarFallback } from '@ui-sdk/react/avatar'
import { cn } from '@/lib/utils'
import type { AuthorKind, WorkspaceActor } from '@/lib/types'

export function authorTag({ kind, handle, name }: WorkspaceActor) {
  return `@${kind === 'external-agent' ? (name ?? handle) : handle}`
}

interface AuthorAvatarProps {
  handle: string
  kind: AuthorKind
  size?: 'sm' | 'md'
}

const KIND_STYLES: Record<AuthorKind, string> = {
  human: 'rounded-full bg-primary text-primary-foreground',
  agent: 'rounded-md bg-agent text-agent-foreground font-mono',
  'external-agent': 'rounded-md border-2 border-agent bg-card text-foreground font-mono',
}

export function AuthorAvatar({ handle, kind, size = 'md' }: AuthorAvatarProps) {
  return (
    <Avatar
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center text-sm font-semibold uppercase select-none',
        size === 'md' ? 'size-9' : 'size-6 text-xs',
        KIND_STYLES[kind],
      )}
    >
      <AvatarFallback>{handle.slice(0, kind === 'human' ? 2 : 1)}</AvatarFallback>
    </Avatar>
  )
}

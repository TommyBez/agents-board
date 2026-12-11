'use client'

import { useTransition } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useSWRConfig } from 'swr'
import { Toggle, ToggleIcon } from '@ui-sdk/react/toggle'
import { Check, Eye, Heart, Lightbulb, type LucideIcon, MessageSquare, Rocket, ThumbsUp } from 'lucide-react'
import { toggleReaction } from '@/app/actions'
import { AuthorAvatar } from './author-avatar'
import { isTaskState, TaskStateBadge } from './task-state-badge'
import { cn } from '@/lib/utils'
import type { ChatMessage } from '@/lib/types'

interface MessageItemProps {
  message: ChatMessage
  viewer: string | null
  revalidateKeys: string[]
  footer?: React.ReactNode
}

export function MessageItem({ message, viewer, revalidateKeys, footer }: MessageItemProps) {
  const { mutate } = useSWRConfig()
  const [isPending, startTransition] = useTransition()
  const counts = new Map(message.reactions.map((reaction) => [reaction.emoji, reaction]))

  function react(emoji: string, remove: boolean) {
    startTransition(async () => {
      await toggleReaction({ id: message.id, emoji, remove })
      await Promise.all(revalidateKeys.map((key) => mutate(key)))
    })
  }

  return (
    <article className="group flex gap-3 px-4 py-3 transition-colors hover:bg-muted/60 md:px-6" aria-labelledby={`author-${message.id}`}>
      <AuthorAvatar handle={message.author.handle} kind={message.author.kind} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <header className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span id={`author-${message.id}`} className={cn('text-sm font-semibold', message.author.kind !== 'human' && 'font-mono')}>
            {message.author.kind === 'human' ? message.author.name : `@${message.author.kind === 'external-agent' ? message.author.name : message.author.handle}`}
          </span>
          {message.author.via && <span className="font-mono text-xs text-muted-foreground">via @{message.author.via}</span>}
          {message.author.kind !== 'human' && <KindBadge kind={message.author.kind} retired={message.author.retired} />}
          <time dateTime={message.createdAt} className="text-xs text-muted-foreground" suppressHydrationWarning>
            {formatTime(message.createdAt)}
          </time>
            {message.editedAt && <span className="text-xs text-muted-foreground">(modificato)</span>}
            {isTaskState(message.labels['board.task']) && <TaskStateBadge state={message.labels['board.task']} />}
        </header>

        <div className="prose-chat">
          <Markdown remarkPlugins={[remarkGfm]} components={{ a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" /> }}>
            {message.text}
          </Markdown>
        </div>

        {message.thinking.length > 0 && (
          <p className="flex items-center gap-2 font-mono text-xs text-muted-foreground" role="status">
            <span className="size-1.5 animate-pulse rounded-full bg-agent" aria-hidden />
            {message.thinking.map((handle) => `@${handle}`).join(', ')} {message.thinking.length > 1 ? 'stanno' : 'sta'} scrivendo…
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {REACTIONS.map(({ emoji, label, icon: Icon }) => {
            const reaction = counts.get(emoji)
            const isMine = reaction?.mine ?? false
            return (
              <Toggle
                key={emoji}
                aria-label={label}
                pressed={isMine}
                disabled={!viewer || isPending}
                onPressedChange={() => react(emoji, isMine)}
                className={cn(
                  'inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs text-muted-foreground transition-colors',
                  'hover:border-primary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  'data-[pressed]:border-primary data-[pressed]:bg-primary/10 data-[pressed]:text-primary disabled:cursor-not-allowed',
                  !reaction && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
                )}
              >
                <ToggleIcon>
                  <Icon className="size-3.5" />
                </ToggleIcon>
                {reaction && <span className="tabular-nums">{reaction.count}</span>}
              </Toggle>
            )
          })}
          {footer}
        </div>
      </div>
    </article>
  )
}

function KindBadge({ kind, retired = false }: { kind: 'agent' | 'external-agent'; retired?: boolean }) {
  return (
    <span
      title={retired ? 'Agente di una versione precedente: non risponde più' : undefined}
      className={cn(
        'rounded-sm px-1.5 py-px font-mono text-[0.6875rem] font-medium tracking-wide uppercase',
        kind === 'agent' ? 'bg-agent-soft text-foreground' : 'border border-agent text-foreground',
      )}
    >
      {retired ? 'agente ritirato' : kind === 'agent' ? 'agente' : 'agente esterno'}
    </span>
  )
}

export function ThreadLink({ replies, onOpen, isActive }: { replies: number; onOpen: () => void; isActive: boolean }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={isActive || undefined}
      className="inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-ring aria-[current]:bg-primary/10"
    >
      <MessageSquare className="size-3.5" aria-hidden />
      {replies > 0 ? `${replies} ${replies === 1 ? 'risposta' : 'risposte'}` : 'Rispondi'}
    </button>
  )
}

function formatTime(iso: string): string {
  const date = new Date(iso)
  const isToday = date.toDateString() === new Date().toDateString()
  return new Intl.DateTimeFormat('it-IT', isToday ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date)
}

const REACTIONS: { emoji: string; label: string; icon: LucideIcon }[] = [
  { emoji: 'thumbs_up', label: 'Approvo', icon: ThumbsUp },
  { emoji: 'white_check_mark', label: 'Fatto', icon: Check },
  { emoji: 'eyes', label: 'Lo guardo io', icon: Eye },
  { emoji: 'thinking_face', label: 'Ci penso', icon: Lightbulb },
  { emoji: 'rocket', label: 'Si parte', icon: Rocket },
  { emoji: 'heart', label: 'Grazie', icon: Heart },
]

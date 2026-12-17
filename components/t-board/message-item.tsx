'use client'

import { useId, useState, type ReactNode } from 'react'
import { MenuGroup, MenuItem } from '@ui-sdk/react/menu'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { BookmarkPlus, Copy, Ellipsis, ListPlus, MessageSquare, Pencil, SmilePlus } from 'lucide-react'
import { KindBadge } from '@/components/ui/avatar'
import { FormDialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import { MessageBody } from '@/components/ui/message-body'
import { MessageAttachments, ReactionLabel } from '@/components/ui/message-parts'
import { useAction } from '@/components/ui/use-action'
import { MAX_TEXT } from '@/lib/board/limits'
import { threadPath } from '@/lib/channels/routes'
import { viaPerson } from '@/lib/mentions'
import { reactionDisplay, REACTIONS } from '@/lib/messages/reactions'
import { snippet } from '@/lib/messages/snippet'
import type { LiveStatus } from '@/lib/messages/typing'
import type { ChatMessage, ChatThread } from '@/lib/types'
import { cn } from '@/lib/utils'
import { ActorAvatar, ActorName } from './author'
import { useDates } from './dates'
import { useEnvironment } from './environment'
import { plural } from './format'
import { useMutations, useSaveToInbox } from './mutations'
import { useRoute } from './navigation'
import { MESSAGE_ROW, type MessagePlace } from './row-layout'
import { TaskChip } from './task-card'
import { ConvertToTaskDialog } from './task-dialogs'
import { TypingStatus } from './typing'
import { copyLink, Options } from './ui'

export function FeedMessage({ summary, typing }: { summary: ChatThread; typing: LiveStatus[] }) {
  const { openThread, thread } = useRoute()
  const { root, replies } = summary
  return (
    <MessageRow message={root} place="feed" highlight={thread === root.id} onReply={() => openThread(root.id)}>
      {(replies > 0 || root.task) && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {root.task && <TaskChip root={root} task={root.task} />}
          {replies > 0 && <RepliesLink summary={summary} />}
        </div>
      )}
      {thread !== root.id && <TypingStatus items={typing} thread={root.id} />}
    </MessageRow>
  )
}

export function ThreadMessage({ message, highlight, match }: { message: ChatMessage; highlight: boolean; match?: string }) {
  return <MessageRow message={message} place="thread" highlight={highlight} match={match} />
}

export function revealMessage(list: HTMLElement, id: string) {
  list.querySelector(`[data-message-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' })
}

const REVEAL_ON_HOVER =
  '[@media(hover:hover)_and_(pointer:fine)]:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-has-aria-expanded:pointer-events-auto group-has-aria-expanded:opacity-100'

interface MessageRowProps {
  message: ChatMessage
  place: MessagePlace
  highlight: boolean
  match?: string
  onReply?: () => void
  children?: ReactNode
}

function MessageRow({ message, place, highlight, match, onReply, children }: MessageRowProps) {
  const { compactMenus } = useEnvironment()
  const { go } = useRoute()
  const { time, fullDate } = useDates()
  const action = useAction()
  const { run, pending, error } = action
  const { toggleReaction } = useMutations()
  const saveToInbox = useSaveToInbox(action)
  const [dialog, setDialog] = useState<'edit' | 'convert' | null>(null)
  const [showReactions, setShowReactions] = useState(false)
  const { author, id, text, channel } = message
  const label = useId()
  const mine = new Set(message.reactions.filter((row) => row.mine).map((row) => row.emoji))
  const choices = REACTIONS.map((emoji) => ({ emoji, ...reactionDisplay(emoji) }))
  const quick = [
    onReply && { title: 'Rispondi', icon: MessageSquare, run: onReply },
    !message.re && !message.task && { title: 'Trasforma in task', icon: ListPlus, run: () => setDialog('convert') },
    { title: 'Salva in posta', icon: BookmarkPlus, run: () => saveToInbox(id) },
  ].filter((item) => !!item)
  const react = (emoji: string) => {
    setShowReactions(false)
    run(() => toggleReaction({ id, emoji, remove: mine.has(emoji) }))
  }

  return (
    <article
      data-message-id={id}
      className={cn(
        'group relative transition-colors hover:bg-[#f7f8fb]',
        MESSAGE_ROW[place],
        highlight && 'bg-accent/65 hover:bg-accent/75',
      )}
      aria-labelledby={label}
    >
      <button
        type="button"
        className="mt-0.5 inline-flex shrink-0 self-start rounded-lg"
        aria-label={`Task di @${author.handle}`}
        onClick={() => go('progetti', { actor: author.handle })}
        title={`Task di @${author.handle}`}
      >
        <ActorAvatar {...author} />
      </button>
      <div className="min-w-0 flex-1">
        <header className="mb-1 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 pr-9 md:pr-1 [@media(hover:none)]:pr-9 [@media(pointer:coarse)]:pr-9">
          <span
            id={label}
            className="max-w-full truncate text-[15px] leading-5 font-semibold tracking-[-.01em]"
            title={`@${author.handle}`}
          >
            <ActorName {...author} />
          </span>
          <KindBadge
            kind={author.kind}
            className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10px] leading-[14px] font-semibold tracking-[.04em] uppercase"
          />
          {author.via && <span className="max-w-full truncate text-[12px] text-muted-foreground">{viaPerson(author.via)}</span>}
          <time
            dateTime={message.createdAt}
            title={fullDate(message.createdAt)}
            className="text-[12px] font-normal text-muted-foreground tabular-nums"
          >
            {time(message.createdAt)}
          </time>
          {message.editedAt && (
            <span className="text-[11px] text-muted-foreground" title={fullDate(message.editedAt)}>
              modificato
            </span>
          )}
        </header>
        {message.deleted ? (
          <p className="subtle italic">Messaggio rimosso</p>
        ) : (
          <>
            <MessageBody text={text} match={match} />
            <MessageAttachments message={id} files={message.attachments} />
            {message.thinking.length > 0 && (
              <p className="subtle mt-2 flex items-center gap-2" role="status">
                <span className="size-2 animate-pulse rounded-full bg-amber-400" />
                {message.thinking.map((handle) => '@' + handle).join(', ')} sta scrivendo…
              </p>
            )}
            {message.reactions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {message.reactions.map(({ emoji, count }) => {
                  const { name, supported } = reactionDisplay(emoji)
                  return (
                    <button
                      key={emoji}
                      type="button"
                      title={name}
                      disabled={pending || !supported}
                      aria-label={`${name} · ${count}`}
                      aria-pressed={mine.has(emoji)}
                      onClick={() => react(emoji)}
                      className={cn(
                        'inline-flex min-h-7 items-center gap-1.5 rounded-lg border px-2 text-sm enabled:hover:border-primary/40',
                        mine.has(emoji)
                          ? 'border-primary/30 bg-accent text-primary'
                          : 'border-border bg-muted/75 text-secondary-foreground',
                      )}
                    >
                      <ReactionLabel emoji={emoji} count={count} />
                    </button>
                  )
                })}
              </div>
            )}
            <div
              className={cn(
                'absolute z-10 flex items-center',
                compactMenus
                  ? 'top-1.5 right-2'
                  : cn('-top-2 right-3 gap-0.5 rounded-lg border bg-white p-0.5 shadow-[0_1px_4px_#1c255212] transition-opacity', REVEAL_ON_HOVER),
              )}
            >
              {!compactMenus && (
                <>
                  <Popover open={showReactions} onOpenChange={setShowReactions}>
                    <PopoverTrigger title="Aggiungi reazione" aria-label="Aggiungi reazione" className="icon-btn" disabled={pending}>
                      <SmilePlus />
                    </PopoverTrigger>
                    <PopoverContent className="surface z-50 flex rounded-xl p-1" side="top" sideOffset={6} aria-label="Reazioni">
                      {choices.map(({ emoji, glyph, name }) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => react(emoji)}
                          className="icon-btn size-9 text-lg"
                          title={name}
                          aria-label={name}
                          aria-pressed={mine.has(emoji)}
                        >
                          {glyph}
                        </button>
                      ))}
                    </PopoverContent>
                  </Popover>
                  {quick.map(({ title, icon: Icon, run }) => (
                    <button key={title} type="button" className="icon-btn" title={title} aria-label={title} disabled={pending} onClick={run}>
                      <Icon />
                    </button>
                  ))}
                </>
              )}
              <Options
                title="Altre azioni"
                disabled={pending}
                header={
                  compactMenus && (
                    <MenuGroup className="mb-1.5 flex border-b pb-1.5" aria-label="Reazioni">
                      {choices.map(({ emoji, glyph, name }) => (
                        <MenuItem
                          key={emoji}
                          value={emoji}
                          onSelect={() => react(emoji)}
                          className={cn(
                            'grid size-10 place-items-center rounded-lg text-xl outline-none data-highlighted:bg-muted',
                            mine.has(emoji) && 'bg-accent ring-1 ring-primary/30',
                          )}
                          aria-label={name}
                        >
                          {glyph}
                        </MenuItem>
                      ))}
                    </MenuGroup>
                  )
                }
                items={[
                  ...(compactMenus ? quick : []),
                  { title: 'Copia link', icon: Copy, run: () => void copyLink(threadPath(channel, id)) },
                  message.viewerMayEdit && { title: 'Modifica messaggio', icon: Pencil, run: () => setDialog('edit') },
                ]}
              >
                <Ellipsis />
              </Options>
            </div>
            {error && (
              <div className="mt-2">
                <ErrorNote error={error} />
              </div>
            )}
          </>
        )}
        {children}
      </div>
      {dialog === 'edit' && <EditMessageDialog message={message} onClose={() => setDialog(null)} />}
      {dialog === 'convert' && <ConvertToTaskDialog message={message} onClose={() => setDialog(null)} />}
    </article>
  )
}

function RepliesLink({ summary }: { summary: ChatThread }) {
  const { openThread, thread } = useRoute()
  const { shortDate } = useDates()
  const { root, last, replies } = summary
  return (
    <button
      type="button"
      onClick={() => openThread(root.id)}
      aria-current={thread === root.id || undefined}
      className="inline-flex min-w-0 items-center gap-2 rounded-md py-0.5 pr-2 text-[13px] text-primary hover:underline"
    >
      {last ? <ActorAvatar {...last.author} size="xs" /> : <MessageSquare size={14} />}
      <span className="shrink-0 font-semibold">{plural(replies, 'risposta', 'risposte')}</span>
      {last && (
        <span className="min-w-0 truncate text-muted-foreground">
          <ActorName {...last.author} /> · {snippet(last.text)}
        </span>
      )}
      {last && <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:inline">{shortDate(last.createdAt)}</span>}
    </button>
  )
}

function EditMessageDialog({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const { editMessage } = useMutations()
  const [text, setText] = useState(message.text)
  return (
    <FormDialog
      title="Modifica messaggio"
      submit="Salva"
      disabled={!text.trim() || text === message.text}
      onSubmit={() => editMessage({ id: message.id, revision: message.revision, text })}
      onClose={onClose}
    >
      <textarea
        aria-label="Testo del messaggio"
        className="field min-h-32"
        autoFocus
        maxLength={MAX_TEXT}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </FormDialog>
  )
}

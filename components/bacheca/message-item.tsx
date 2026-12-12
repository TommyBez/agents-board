'use client'

import { useId, useState, type ReactNode } from 'react'
import { formatFileSize } from '@ui-sdk/react/file-input'
import { MenuGroup, MenuItem } from '@ui-sdk/react/menu'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { BookmarkPlus, Copy, Download, Ellipsis, FileText, ListPlus, MessageSquare, Pencil, SmilePlus } from 'lucide-react'
import { MAX_TEXT } from '@/lib/board/limits'
import { threadPath } from '@/lib/channels/routes'
import { viaPerson } from '@/lib/mentions'
import { REACTION_DISPLAY as reactions, REACTIONS } from '@/lib/messages/reactions'
import type { LiveStatus } from '@/lib/messages/typing'
import type { ChatMessage, ChatThread } from '@/lib/types'
import { cn } from '@/lib/utils'
import { fileUrl } from '@/lib/workspace'
import { AuthorAvatar, KindBadge, useActor } from './author'
import { useDates } from './dates'
import { useEnvironment } from './environment'
import { plural, snippet } from './format'
import { MessageBody } from './message-body'
import { useMutations, useSaveToInbox } from './mutations'
import { useRoute } from './navigation'
import { TaskChip } from './task-card'
import { ConvertToTaskDialog } from './task-details'
import { TypingStatus } from './typing'
import { copyLink, ErrorNote, Modal, Options, useAction } from './ui'

/** A thread root in the channel feed, with its task and replies. */
export function FeedMessage({ summary, typing }: { summary: ChatThread; typing: LiveStatus[] }) {
  const { openThread, thread } = useRoute()
  const { root, replies } = summary
  return (
    <MessageRow message={root} className="sm:px-6" highlight={thread === root.id} onReply={() => openThread(root.id)}>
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

/** A root or reply in the thread panel, marked when it is the current search match or jump target. */
export function ThreadMessage({ message, highlight, match }: { message: ChatMessage; highlight: boolean; match?: string }) {
  return <MessageRow message={message} className="sm:px-5" highlight={highlight} match={match} />
}

// Pointer devices show the toolbar only while the message is hovered, focused or has a menu open.
const REVEAL_ON_HOVER =
  '[@media(hover:hover)_and_(pointer:fine)]:pointer-events-none [@media(hover:hover)_and_(pointer:fine)]:opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-has-aria-expanded:pointer-events-auto group-has-aria-expanded:opacity-100'

function MessageRow({
  message,
  highlight,
  match,
  onReply,
  className,
  children,
}: {
  message: ChatMessage
  highlight: boolean
  match?: string
  /** Offered in the channel feed, where replies open in the thread panel. */
  onReply?: () => void
  className: string
  children?: ReactNode
}) {
  const { compactMenus } = useEnvironment()
  const { go } = useRoute()
  const { time, fullDate } = useDates()
  const action = useAction()
  const { run, pending, error } = action
  const { toggleReaction } = useMutations()
  const saveToInbox = useSaveToInbox(action)
  const save = () => saveToInbox(id)
  const [dialog, setDialog] = useState<'edit' | 'convert' | null>(null)
  const [showReactions, setShowReactions] = useState(false)
  const { author, id, text, channel } = message
  const label = useId()
  const actor = useActor(author.handle)
  const canPromote = !message.re && !message.task
  const asTask = () => setDialog('convert')
  const react = (emoji: string) => {
    setShowReactions(false)
    run(() => toggleReaction({ id, emoji, remove: Boolean(message.reactions.find((row) => row.emoji === emoji)?.mine) }))
  }

  return (
    <article
      data-message-id={id}
      className={cn(
        'group relative flex min-w-0 gap-3 px-4 py-3 transition-colors hover:bg-[#f7f8fb]',
        className,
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
        <AuthorAvatar {...author} />
      </button>
      <div className="min-w-0 flex-1">
        <header className="mb-1 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 pr-9 md:pr-1 [@media(hover:none)]:pr-9 [@media(pointer:coarse)]:pr-9">
          <span
            id={label}
            className="max-w-full truncate text-[15px] leading-5 font-semibold tracking-[-.01em]"
            title={`@${author.handle}`}
          >
            {actor?.name ?? author.name}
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
            {message.attachments.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {message.attachments.map((file) => (
                  <a
                    key={file.id}
                    className="flex min-w-0 items-center gap-2.5 rounded-xl border bg-white p-2.5 text-sm hover:border-primary/40"
                    href={fileUrl(id, file.id)}
                    download={file.name}
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-primary">
                      <FileText size={17} />
                    </span>
                    <span className="min-w-0">
                      <span className="block max-w-[190px] truncate font-medium">{file.name}</span>
                      <span className="block text-xs text-muted-foreground">{formatFileSize(file.size)}</span>
                    </span>
                    <Download size={15} className="ml-auto shrink-0 text-muted-foreground" />
                  </a>
                ))}
              </div>
            )}
            {message.thinking.length > 0 && (
              <p className="subtle mt-2 flex items-center gap-2" role="status">
                <span className="size-2 animate-pulse rounded-full bg-amber-400" />
                {message.thinking.map((handle) => '@' + handle).join(', ')} sta scrivendo…
              </p>
            )}
            {message.reactions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {message.reactions.map(({ emoji, count, mine }) => {
                  const [glyph, name] = reactions[emoji as keyof typeof reactions] ?? [emoji, emoji]
                  const supported = REACTIONS.some((value) => value === emoji)
                  return (
                    <button
                      key={emoji}
                      type="button"
                      title={name}
                      disabled={pending || !supported}
                      aria-label={`${name} · ${count}`}
                      aria-pressed={mine}
                      onClick={() => react(emoji)}
                      className={cn(
                        'inline-flex min-h-7 items-center gap-1.5 rounded-lg border px-2 text-sm enabled:hover:border-primary/40',
                        mine ? 'border-primary/30 bg-accent text-primary' : 'border-border bg-muted/75 text-secondary-foreground',
                      )}
                    >
                      {glyph}
                      <span className="text-[12px] font-medium tabular-nums">{count}</span>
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
                      {REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => react(emoji)}
                          className="icon-btn size-9 text-lg"
                          title={reactions[emoji][1]}
                          aria-label={reactions[emoji][1]}
                          aria-pressed={Boolean(message.reactions.find((row) => row.emoji === emoji)?.mine)}
                        >
                          {reactions[emoji][0]}
                        </button>
                      ))}
                    </PopoverContent>
                  </Popover>
                  {onReply && (
                    <button type="button" className="icon-btn" aria-label="Rispondi" title="Rispondi" onClick={onReply}>
                      <MessageSquare />
                    </button>
                  )}
                  {canPromote && (
                    <button type="button" className="icon-btn" title="Trasforma in task" aria-label="Trasforma in task" onClick={asTask}>
                      <ListPlus />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    title="Salva in posta"
                    aria-label="Salva in posta"
                    disabled={pending}
                    onClick={save}
                  >
                    <BookmarkPlus />
                  </button>
                </>
              )}
              <Options
                title="Altre azioni"
                disabled={pending}
                header={
                  compactMenus && (
                    <MenuGroup className="mb-1.5 flex border-b pb-1.5" aria-label="Reazioni">
                      {REACTIONS.map((emoji) => (
                        <MenuItem
                          key={emoji}
                          value={emoji}
                          onSelect={() => react(emoji)}
                          className={cn(
                            'grid size-10 place-items-center rounded-lg text-xl outline-none data-highlighted:bg-muted',
                            message.reactions.some((r) => r.emoji === emoji && r.mine) && 'bg-accent ring-1 ring-primary/30',
                          )}
                          aria-label={reactions[emoji][1]}
                        >
                          {reactions[emoji][0]}
                        </MenuItem>
                      ))}
                    </MenuGroup>
                  )
                }
                items={[
                  compactMenus && !!onReply && { title: 'Rispondi', icon: MessageSquare, run: onReply },
                  compactMenus && canPromote && { title: 'Trasforma in task', icon: ListPlus, run: asTask },
                  compactMenus && { title: 'Salva in posta', icon: BookmarkPlus, run: save },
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
  const author = useActor(last?.author.handle ?? '')
  return (
    <button
      type="button"
      onClick={() => openThread(root.id)}
      aria-current={thread === root.id || undefined}
      className="inline-flex min-w-0 items-center gap-2 rounded-md py-0.5 pr-2 text-[13px] text-primary hover:underline"
    >
      {last ? <AuthorAvatar {...last.author} size="xs" /> : <MessageSquare size={14} />}
      <span className="shrink-0 font-semibold">{plural(replies, 'risposta', 'risposte')}</span>
      {last && (
        <span className="min-w-0 truncate text-muted-foreground">
          {author?.name ?? last.author.name} · {snippet(last.text)}
        </span>
      )}
      {last && <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:inline">{shortDate(last.createdAt)}</span>}
    </button>
  )
}

function EditMessageDialog({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const { pending, run, error } = useAction()
  const { editMessage } = useMutations()
  const [text, setText] = useState(message.text)
  return (
    <Modal title="Modifica messaggio" onClose={onClose} busy={pending}>
      <form
        className="scroll-pane space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          run(() => editMessage({ id: message.id, revision: message.revision, text }), onClose)
        }}
      >
        <textarea
          aria-label="Testo del messaggio"
          className="field min-h-32"
          autoFocus
          maxLength={MAX_TEXT}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={pending}
        />
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="button" disabled={pending} onClick={onClose}>
            Annulla
          </button>
          <button type="submit" className="button primary" disabled={pending || !text.trim() || text === message.text}>
            Salva
          </button>
        </div>
      </form>
    </Modal>
  )
}

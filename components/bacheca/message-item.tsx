'use client'

import { useId, useState } from 'react'
import { MessageBody } from './message-body'
import { formatFileSize } from '@ui-sdk/react/file-input'
import { MenuGroup, MenuItem } from '@ui-sdk/react/menu'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { toast } from '@ui-sdk/react/toast'
import { BookmarkPlus, ChevronRight, Copy, Download, Ellipsis, FileText, ListPlus, MessageSquare, Pencil, SmilePlus } from 'lucide-react'
import { MAX_TEXT } from '@/lib/board/limits'
import { REACTIONS } from '@/lib/board/reactions'
import { channelPath } from '@/lib/channels/policy'
import { updateInbox } from '@/lib/inbox/actions'
import { editMessage, toggleReaction } from '@/lib/messages/actions'
import { convertToTask } from '@/lib/tasks/actions'
import { taskStateFromLabels } from '@/lib/tasks/policy'
import type { ChatMessage, ChatThread } from '@/lib/types'
import { cn } from '@/lib/utils'
import { AssigneeSelect } from './assignee-select'
import { AuthorAvatar, useActor } from './author'
import { fullDate, shortDate, snippet, time } from './format'
import { TypingStatus, type LiveStatus } from './typing'
import { useWorkspace } from './navigation'
import { TaskStateBadge } from './task-state-badge'
import { ErrorNote, Modal, Options, useAction } from './ui'
import { useWorkspaceUpdates } from './workspace-data'

const reactions = {
  thumbs_up: ['👍', 'Approvo'],
  eyes: ['👀', 'Lo guardo io'],
  white_check_mark: ['✅', 'Fatto'],
  rocket: ['🚀', 'Si parte'],
  heart: ['❤️', 'Grazie'],
  thinking_face: ['🤔', 'Ci penso'],
} as const

export async function copyThreadLink(channel: string, id: string) {
  const url = new URL(channelPath(channel), window.location.origin)
  url.searchParams.set('thread', id)
  try {
    await navigator.clipboard.writeText(url.href)
    toast('Link copiato')
  } catch {
    toast('Copia del link non riuscita.')
  }
}

export function MessageItem({
  message,
  summary,
  highlight,
  typing,
  match,
}: {
  message: ChatMessage
  summary?: ChatThread
  highlight?: boolean
  typing?: LiveStatus[]
  match?: string
}) {
  const { viewer, openThread, thread, go, isAdmin, compactMenus, today } = useWorkspace()
  const refresh = useWorkspaceUpdates()
  const { run, pending, error } = useAction()
  const [dialog, setDialog] = useState<{ type: 'edit' | 'convert'; message: ChatMessage } | null>(null)
  const [showReactions, setShowReactions] = useState(false)
  const { author, id, text, channel } = message
  const label = useId()
  const actor = useActor(author.handle)
  const taskState = taskStateFromLabels(message.labels)
  const own = author.kind === 'human' && author.handle === viewer
  const canEdit = own && !(taskState && message.labels.assegnato === 'dev' && !isAdmin)
  const canPromote = !message.re && !taskState
  const asTask = () => setDialog({ type: 'convert', message })
  const save = () =>
    run(
      () => updateInbox({ id, action: 'add' }),
      () => {
        void refresh.inbox()
        toast('Salvato in posta', { action: { label: 'Apri', onAction: () => go('posta') } })
      },
    )
  const react = (emoji: string) => {
    setShowReactions(false)
    run(
      () => toggleReaction({ id, emoji, remove: Boolean(message.reactions.find((row) => row.emoji === emoji)?.mine) }),
      () => {
        void refresh.conversations()
      },
    )
  }

  return (
    <article
      data-message-id={id}
      className={cn(
        'message-row group relative flex min-w-0 gap-3 px-4 py-3 transition-colors hover:bg-[#f7f8fb]',
        summary ? 'sm:px-6' : 'sm:px-5',
        (highlight || (summary && thread === id)) && 'bg-accent/65 hover:bg-accent/75',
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
          {author.kind !== 'human' && (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10px] leading-[14px] font-semibold tracking-[.04em] uppercase',
                author.kind === 'agent' ? 'bg-agent-soft text-agent-foreground' : 'bg-[#ece7fc] text-[#6640a5]',
              )}
            >
              {author.kind === 'agent' ? 'Agente' : 'MCP'}
            </span>
          )}
          {author.via && <span className="max-w-full truncate text-[12px] text-muted-foreground">via @{author.via}</span>}
          <time
            dateTime={message.createdAt}
            title={fullDate(message.createdAt, !!today)}
            className="text-[12px] font-normal text-muted-foreground tabular-nums"
          >
            {time(message.createdAt, !!today)}
          </time>
          {message.editedAt && (
            <span className="text-[11px] text-muted-foreground" title={fullDate(message.editedAt, !!today)}>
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
                    href={`/api/files?message=${encodeURIComponent(id)}&file=${encodeURIComponent(file.id)}`}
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
                  : 'message-tools -top-2 right-3 gap-0.5 rounded-lg border bg-white p-0.5 shadow-[0_1px_4px_#1c255212] transition-opacity',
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
                  {summary && (
                    <button type="button" className="icon-btn" aria-label="Rispondi" title="Rispondi" onClick={() => openThread(id)}>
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
                  compactMenus && !!summary && { title: 'Rispondi', icon: MessageSquare, run: () => openThread(id) },
                  compactMenus && canPromote && { title: 'Trasforma in task', icon: ListPlus, run: asTask },
                  compactMenus && { title: 'Salva in posta', icon: BookmarkPlus, run: save },
                  { title: 'Copia link', icon: Copy, run: () => void copyThreadLink(channel, id) },
                  canEdit && { title: 'Modifica messaggio', icon: Pencil, run: () => setDialog({ type: 'edit', message }) },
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
        {summary && <ThreadLink summary={summary} />}
        {typing && thread !== id && <TypingStatus items={typing} thread={id} />}
      </div>
      {dialog && <MessageDialog {...dialog} own={own} onClose={() => setDialog(null)} />}
    </article>
  )
}

function ThreadLink({ summary }: { summary: ChatThread }) {
  const { openThread, thread, today } = useWorkspace()
  const { root, last, replies } = summary
  const author = useActor(last?.author.handle ?? '')
  const assigned = useActor(root.labels.assegnato ?? '')
  const state = taskStateFromLabels(root.labels)
  if (!replies && !state) return null
  return (
    <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      {state && (
        <button
          type="button"
          onClick={() => openThread(root.id)}
          aria-current={thread === root.id || undefined}
          className="inline-flex min-w-0 items-center gap-2 rounded-lg border bg-card px-1.5 py-1 text-[13px] font-medium text-secondary-foreground hover:border-primary/40 hover:text-primary"
        >
          <span className="sr-only">Apri task · {snippet(root.text).slice(0, 100)} · </span>
          <TaskStateBadge state={state} />
          {assigned && <AuthorAvatar {...assigned} size="xs" />}
          <span className="min-w-0 truncate">{assigned?.name ?? root.labels.assegnato ?? 'Da assegnare'}</span>
          {root.labels.project && (
            <span className="hidden max-w-[13em] truncate border-l pl-2 text-[12px] font-normal text-muted-foreground sm:block">
              {root.labels.project}
            </span>
          )}
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      )}
      {replies > 0 && (
        <button
          type="button"
          onClick={() => openThread(root.id)}
          aria-current={thread === root.id || undefined}
          className="inline-flex min-w-0 items-center gap-2 rounded-md py-0.5 pr-2 text-[13px] text-primary hover:underline"
        >
          {last ? <AuthorAvatar {...last.author} size="xs" /> : <MessageSquare size={14} />}
          <span className="shrink-0 font-semibold">
            {replies} {replies === 1 ? 'risposta' : 'risposte'}
          </span>
          {last && (
            <span className="min-w-0 truncate text-muted-foreground">
              {author?.name ?? last.author.name} · {snippet(last.text)}
            </span>
          )}
          {last && (
            <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:inline">{shortDate(last.createdAt, !!today)}</span>
          )}
        </button>
      )}
    </div>
  )
}

function MessageDialog({
  message,
  type,
  own,
  onClose,
}: {
  message: ChatMessage
  type: 'edit' | 'convert'
  own: boolean
  onClose: () => void
}) {
  const { openThread } = useWorkspace()
  const { pending, run, error } = useAction()
  const refresh = useWorkspaceUpdates()
  const [assignee, setAssignee] = useState<string | null>(null)
  const [text, setText] = useState(message.text)
  const convert = type === 'convert'
  return (
    <Modal title={convert ? 'Trasforma in task' : 'Modifica messaggio'} onClose={onClose} busy={pending}>
      <form
        className="scroll-pane space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          run(
            () =>
              convert ? convertToTask({ id: message.id, assignee }) : editMessage({ id: message.id, revision: message.revision, text }),
            () => {
              onClose()
              void refresh.conversations()
              if (convert) openThread(message.id)
            },
          )
        }}
      >
        {convert ? (
          <>
            <p className="line-clamp-5 rounded-xl bg-muted p-3 text-sm wrap-anywhere">{snippet(text)}</p>
            <AssigneeSelect value={assignee} onChange={setAssignee} channel={message.channel} allowDev={own} disabled={pending} />
          </>
        ) : (
          <textarea
            aria-label="Testo del messaggio"
            className="field min-h-32"
            autoFocus
            maxLength={MAX_TEXT}
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={pending}
          />
        )}
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="button" disabled={pending} onClick={onClose}>
            Annulla
          </button>
          <button type="submit" className="button primary" disabled={pending || (!convert && (!text.trim() || text === message.text))}>
            {convert ? 'Crea task' : 'Salva'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

import { MenuGroup, MenuItem } from '@ui-sdk/react/menu'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { toast } from '@ui-sdk/react/toast'
import { BookmarkPlus, Copy, Ellipsis, ListPlus, MessageSquare, Pencil, SmilePlus } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { startTransition, useId, useOptimistic, useState, useTransition } from 'react'
import type { ReactNode } from 'react'

import { attempt } from '@/components/ui/action-form'
import { Avatar, KindBadge } from '@/components/ui/avatar'
import { FormDialog, useDialog } from '@/components/ui/dialog'
import { MessageBody } from '@/components/ui/message-body'
import { MessageAttachments, ReactionLabel } from '@/components/ui/message-parts'
import { MAX_TEXT } from '@/lib/board/limits'
import { updateInbox } from '@/lib/inbox/actions'
import { viaPerson } from '@/lib/mentions'
import { editMessage, toggleReaction } from '@/lib/messages/actions'
import { reactionDisplay, REACTIONS, toggledReaction } from '@/lib/messages/reactions'
import { snippet } from '@/lib/messages/snippet'
import type { TypingActor } from '@/lib/messages/typing'
import { inboxPath, openPath, personPath, threadIn } from '@/lib/spaces/routes'
import type { ChatMessage, ChatThread, Directory } from '@/lib/types'
import { cn } from '@/lib/utils'

import { useAudience } from './audience-line'
import { useDates } from './dates'
import { plural } from './format'
import { MESSAGE_ROW } from './row-layout'
import type { MessagePlace } from './row-layout'
import { TaskChip } from './task-card'
import { ConvertToTaskDialog } from './task-dialogs'
import { ThreadLink } from './thread-link'
import { TypingStatus } from './typing'
import { copyLink, Options } from './ui'
import { useSpace } from './use-space'

interface Reader {
  directory: Promise<Directory>
}

interface RowReader extends Reader {
  readOnly: boolean
}

interface FeedMessageProps extends RowReader {
  summary: ChatThread
  typing: TypingActor[]
  base: string
  pages: number
}

export const FeedMessage = ({ summary, typing, pages, ...reader }: FeedMessageProps) => {
  const router = useRouter()
  const { root, replies } = summary
  const href = threadIn(reader.base, root.id, { pages })
  const open = usePathname() === threadIn(reader.base, root.id)
  return (
    <MessageRow
      {...reader}
      message={root}
      place="feed"
      highlight={open}
      onReply={() => {
        router.push(href, { scroll: false })
      }}
    >
      {(replies > 0 || root.task) && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {root.task && <TaskChip root={root} task={root.task} href={href} />}
          {replies > 0 && <RepliesLink summary={summary} href={href} />}
        </div>
      )}
      {!open && <TypingStatus items={typing} thread={root.id} />}
    </MessageRow>
  )
}

interface ThreadMessageProps extends RowReader {
  message: ChatMessage
  highlight: boolean
  match?: string
}

export const ThreadMessage = (props: ThreadMessageProps) => <MessageRow {...props} place="thread" />

export const revealMessage = (list: HTMLElement, id: string) => {
  list.querySelector(`[data-message-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' })
}

const HOVER_TOOLBAR = [
  'desktop:-top-2 desktop:right-3 desktop:gap-0.5 desktop:rounded-lg desktop:border desktop:bg-white desktop:p-0.5',
  'desktop:shadow-[0_1px_4px_#1c255212] desktop:transition-opacity desktop:pointer-events-none desktop:opacity-0',
  'group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100',
  'group-has-aria-expanded:pointer-events-auto group-has-aria-expanded:opacity-100',
]

interface MessageRowProps extends RowReader {
  message: ChatMessage
  place: MessagePlace
  highlight: boolean
  match?: string
  base?: string
  onReply?: () => void
  children?: ReactNode
}

const MessageRow = ({ message, place, highlight, match, base, onReply, children, directory, readOnly }: MessageRowProps) => {
  const space = useSpace()
  const { time, fullDate } = useDates()
  const { pending, save: saveToInbox } = useSaveToInbox()
  const [editing, setEditing] = useState<'edit' | 'convert' | null>(null)
  const dialog = useDialog()
  const open = (kind: 'edit' | 'convert') => {
    setEditing(kind)
    dialog.handleShow()
  }
  const [showReactions, setShowReactions] = useState(false)
  const { author, id, text } = message
  const label = useId()
  const reactions = useReactions(id, message.reactions)
  const mine = new Set(reactions.shown.filter((row) => row.mine).map((row) => row.emoji))
  const choices = REACTIONS.map((emoji) => ({ emoji, ...reactionDisplay(emoji) }))
  const quick = [
    onReply && { title: 'Rispondi', icon: MessageSquare, handleSelect: onReply },
    message.re === null &&
      !message.task && {
        title: 'Trasforma in task',
        icon: ListPlus,
        handleSelect: () => {
          open('convert')
        },
      },
    {
      title: 'Salva in posta',
      icon: BookmarkPlus,
      handleSelect: () => {
        saveToInbox(id)
      },
    },
  ].filter((item) => item !== undefined && item !== false)
  const react = (emoji: string) => {
    setShowReactions(false)
    reactions.toggle(emoji, mine.has(emoji))
  }

  return (
    <article
      data-message-id={id}
      className={cn(
        'group relative transition-colors hover:bg-[#f7f8fb]',
        MESSAGE_ROW[place],
        highlight && 'bg-accent/65 hover:bg-accent/75'
      )}
      aria-labelledby={label}
    >
      <AuthorAvatar author={author} />
      <div className="min-w-0 flex-1">
        <header className="desktop:pr-1 mb-1 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 pr-9">
          <span
            id={label}
            className="max-w-full truncate text-[15px] leading-5 font-semibold tracking-[-.01em]"
            title={`@${author.handle}`}
          >
            {author.name}
          </span>
          <KindBadge
            kind={author.kind}
            className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10px] leading-[14px] font-semibold tracking-[.04em] uppercase"
          />
          {author.via !== undefined && (
            <span className="text-muted-foreground max-w-full truncate text-[12px]">{viaPerson(author.via)}</span>
          )}
          <time
            dateTime={message.createdAt}
            title={fullDate(message.createdAt)}
            className="text-muted-foreground text-[12px] font-normal tabular-nums"
          >
            {time(message.createdAt)}
          </time>
          {message.editedAt !== null && (
            <span className="text-muted-foreground text-[11px]" title={fullDate(message.editedAt)}>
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
            {reactions.shown.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {reactions.shown.map(({ emoji, count }) => {
                  const { name, supported } = reactionDisplay(emoji)
                  return (
                    <button
                      key={emoji}
                      type="button"
                      title={name}
                      disabled={!supported || readOnly}
                      aria-label={`${name} · ${count}`}
                      aria-pressed={mine.has(emoji)}
                      onClick={() => {
                        react(emoji)
                      }}
                      className={cn(
                        'enabled:hover:border-primary/40 inline-flex min-h-7 items-center gap-1.5 rounded-lg border px-2 text-sm',
                        mine.has(emoji) ? 'border-primary/30 bg-accent text-primary' : 'border-border bg-muted/75 text-secondary-foreground'
                      )}
                    >
                      <ReactionLabel emoji={emoji} count={count} />
                    </button>
                  )
                })}
              </div>
            )}
            {!readOnly && (
              <div className={cn('absolute top-1.5 right-2 z-10 flex items-center', HOVER_TOOLBAR)}>
                <div className="desktop:contents hidden">
                  <Popover open={showReactions} onOpenChange={setShowReactions}>
                    <PopoverTrigger title="Aggiungi reazione" aria-label="Aggiungi reazione" className="icon-btn" disabled={pending}>
                      <SmilePlus />
                    </PopoverTrigger>
                    <PopoverContent className="surface z-50 flex rounded-xl p-1" side="top" sideOffset={6} aria-label="Reazioni">
                      {choices.map(({ emoji, glyph, name }) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            react(emoji)
                          }}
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
                  {quick.map(({ title, icon: Icon, handleSelect }) => (
                    <button
                      key={title}
                      type="button"
                      className="icon-btn"
                      title={title}
                      aria-label={title}
                      disabled={pending}
                      onClick={handleSelect}
                    >
                      <Icon />
                    </button>
                  ))}
                </div>
                <Options
                  title="Altre azioni"
                  disabled={pending}
                  header={
                    <MenuGroup className="desktop:hidden mb-1.5 flex border-b pb-1.5" aria-label="Reazioni">
                      {choices.map(({ emoji, glyph, name }) => (
                        <MenuItem
                          key={emoji}
                          value={emoji}
                          onSelect={() => {
                            react(emoji)
                          }}
                          className={cn(
                            'data-highlighted:bg-muted grid size-10 place-items-center rounded-lg text-xl outline-none',
                            mine.has(emoji) && 'bg-accent ring-primary/30 ring-1'
                          )}
                          aria-label={name}
                        >
                          {glyph}
                        </MenuItem>
                      ))}
                    </MenuGroup>
                  }
                  items={[
                    ...quick.map((item) => ({ ...item, className: 'desktop:hidden' })),
                    {
                      title: 'Copia link',
                      icon: Copy,
                      handleSelect: () => {
                        void copyLink(openPath(space, id))
                      },
                    },
                    message.viewerMayEdit && {
                      title: 'Modifica messaggio',
                      icon: Pencil,
                      handleSelect: () => {
                        open('edit')
                      },
                    },
                  ]}
                >
                  <Ellipsis />
                </Options>
              </div>
            )}
          </>
        )}
        {children}
      </div>
      {editing === 'edit' && (
        <EditMessageDialog key={dialog.key} open={dialog.open} message={message} directory={directory} onClose={dialog.handleClose} />
      )}
      {editing === 'convert' && (
        <ConvertToTaskDialog
          key={dialog.key}
          open={dialog.open}
          message={message}
          directory={directory}
          base={base}
          onClose={dialog.handleClose}
        />
      )}
    </article>
  )
}

const useReactions = (id: string, reactions: ChatMessage['reactions']) => {
  const space = useSpace()
  const [shown, toggleShown] = useOptimistic(reactions, toggledReaction)
  const toggle = (emoji: string, remove: boolean) => {
    startTransition(async () => {
      toggleShown(emoji)
      const result = await attempt(async () => await toggleReaction({ space, id, emoji, remove }))
      if (!result.ok) {
        toast(result.error)
      }
    })
  }
  return { shown, toggle }
}

const RepliesLink = ({ summary, href }: { summary: ChatThread; href: string }) => {
  const { shortDate } = useDates()
  const { root, last, replies } = summary
  return (
    <ThreadLink
      id={root.id}
      href={href}
      className="text-primary inline-flex min-w-0 items-center gap-2 rounded-md py-0.5 pr-2 text-[13px] hover:underline"
    >
      {last ? <Avatar {...last.author} size="xs" /> : <MessageSquare size={14} />}
      <span className="shrink-0 font-semibold">{plural(replies, 'risposta', 'risposte')}</span>
      {last && (
        <span className="text-muted-foreground min-w-0 truncate">
          {last.author.name} · {snippet(last.text)}
        </span>
      )}
      {last && <span className="text-muted-foreground hidden shrink-0 text-[11px] sm:inline">{shortDate(last.createdAt)}</span>}
    </ThreadLink>
  )
}

interface EditMessageDialogProps extends Reader {
  open: boolean
  message: ChatMessage
  onClose: () => void
}

const EditMessageDialog = ({ open, message, directory, onClose }: EditMessageDialogProps) => {
  const space = useSpace()
  const audience = useAudience({ directory, channel: message.channel })
  const [text, setText] = useState(message.text)
  return (
    <FormDialog
      open={open}
      title="Modifica messaggio"
      submit="Salva"
      disabled={!text.trim() || text === message.text}
      audience={audience}
      action={async () => await editMessage({ space, id: message.id, revision: message.revision, text })}
      onClose={onClose}
    >
      <textarea
        aria-label="Testo del messaggio"
        aria-describedby={audience.id}
        className="field min-h-32"
        data-autofocus
        maxLength={MAX_TEXT}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
        }}
      />
    </FormDialog>
  )
}

export const useSaveToInbox = () => {
  const space = useSpace()
  const router = useRouter()
  const [pending, start] = useTransition()
  const save = (id: string) => {
    start(async () => {
      const result = await attempt(async () => await updateInbox({ space, id, action: 'add' }))
      if (result.ok) {
        toast('Salvato in posta', {
          action: {
            label: 'Apri',
            onAction: () => {
              router.push(inboxPath(space, 'all'))
            },
          },
        })
      } else {
        toast(result.error)
      }
    })
  }
  return { pending, save }
}

const AuthorAvatar = ({ author }: { author: ChatMessage['author'] }) => {
  const space = useSpace()
  if (!author.listed) {
    return (
      <span className="mt-0.5 inline-flex shrink-0 self-start">
        <Avatar {...author} />
      </span>
    )
  }
  return (
    <Link
      href={personPath(space, author.handle)}
      className="mt-0.5 inline-flex shrink-0 self-start rounded-lg"
      aria-label={`Task di @${author.handle}`}
      title={`Task di @${author.handle}`}
    >
      <Avatar {...author} />
    </Link>
  )
}

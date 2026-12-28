'use client'

import {
  FileInput,
  FileInputDropzone,
  FileInputItem,
  FileInputItemRemove,
  FileInputList,
  FileInputTrigger,
  formatFileSize,
} from '@ui-sdk/react/file-input'
import { Textarea } from '@ui-sdk/react/textarea'
import { toast } from '@ui-sdk/react/toast'
import { TriggerMenuInput, createTriggerMenuController } from '@ui-sdk/react/trigger-menu'
import { ArrowUp, Bold, CalendarClock, Clock3, Code2, FileText, Italic, LoaderCircle, Paperclip, ShieldCheck, X } from 'lucide-react'
import { catchError } from 'next/error'
import { useRouter } from 'next/navigation'
import { startTransition, Suspense, use, useMemo, useOptimistic, useRef, useState, useTransition } from 'react'
import type { RefObject } from 'react'

import { Avatar } from '@/components/ui/avatar'
import { Modal } from '@/components/ui/dialog'
import { draftsFor } from '@/components/ui/drafts'
import { ErrorNote } from '@/components/ui/error-note'
import { MessageBody } from '@/components/ui/message-body'
import { MAX_FILES, MAX_FILE_BYTES, MAX_TEXT } from '@/lib/board/limits'
import { peopleIn, unresolvedMentionsNotice } from '@/lib/mentions'
import { sendMessage } from '@/lib/messages/actions'
import { fileProblem, MAX_FILES_SIZE } from '@/lib/messages/attachments'
import {
  chatDraftKey,
  composerScheduleRestriction,
  EMPTY_CHAT_DRAFT,
  FILES_REQUIRE_IMMEDIATE_NOTICE,
  isEmptyChatDraft,
  SCHEDULE_FILES_NOTICE,
  SCHEDULE_REQUIRES_NO_FILES_NOTICE,
  switchChatDraftDestination,
} from '@/lib/messages/draft'
import type { ChatDraft } from '@/lib/messages/draft'
import { REPEATS, scheduleProblem } from '@/lib/messages/repeats'
import { channelPath, scheduledPath, threadIn } from '@/lib/spaces/routes'
import type { Directory, NamedActor, WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { useAudience } from './audience-line'
import { DirectoryChannelSelect } from './channel-select'
import { Choice } from './choice'
import { localInput, tomorrow } from './format'
import { MentionButton, MentionMenu } from './mention-menu'
import { MESSAGE_ROW } from './row-layout'
import type { MessagePlace } from './row-layout'
import { closeNavigation } from './sidebar-nav'
import { ComposerSkeleton } from './skeletons'
import { signalTyping } from './typing'
import { useSpace } from './use-space'
import { Welcome } from './welcome'
import type { Greeting } from './welcome'

const COMPOSITION_CONFIRM_MS = 50

const drafts = draftsFor<ChatDraft>(isEmptyChatDraft)

type Field = RefObject<HTMLTextAreaElement | null>

interface Writer {
  directory: Promise<Directory>
  scheduledFiles: boolean
  externalSync?: boolean | Promise<boolean>
}

interface Echo {
  place: MessagePlace
  author: NamedActor | Promise<NamedActor>
}

interface ChannelComposerProps extends Writer {
  channel: string
  viewer: Promise<NamedActor>
  greeting: Promise<Greeting | null>
}

export const ChannelComposer = ({ channel, viewer, greeting, ...writer }: ChannelComposerProps) => {
  const composer = useDraft({ channel })
  const field = useRef<HTMLTextAreaElement>(null)
  return (
    <>
      <Suspense fallback={null}>
        <Welcome greeting={greeting} />
      </Suspense>
      <MessageField
        {...writer}
        composer={composer}
        field={field}
        placeholder={`Scrivi in #${composer.channel}…`}
        className="sm:px-6"
        echo={{ place: 'feed', author: viewer }}
      />
    </>
  )
}

interface ReplyComposerProps extends Writer {
  channel: string
  thread: string
  field: Field
  viewer: NamedActor
  onPosted: () => void
}

export const ReplyComposer = ({ channel, thread, field, viewer, onPosted, ...writer }: ReplyComposerProps) => {
  const space = useSpace()
  const composer = useDraft({ channel, re: thread })
  const { noSync, at } = composer.draft
  return (
    <MessageField
      {...writer}
      composer={composer}
      field={field}
      placeholder="Rispondi nella conversazione…"
      className="sm:px-4"
      echo={{ place: 'thread', author: viewer }}
      onType={(text) => {
        if (!noSync && (at ?? '') === '' && text.trim()) {
          signalTyping(space, channel, thread)
        }
      }}
      onSending={onPosted}
    />
  )
}

interface DirectMessageDialogProps extends Writer {
  open: boolean
  actor: WorkspaceActor
  channel: string
  base?: string
  onClose: () => void
}

export const DirectMessageDialog = ({ open, actor, channel, base, onClose, ...writer }: DirectMessageDialogProps) => {
  const router = useRouter()
  const space = useSpace()
  const composer = useDraft({ channel, to: actor.handle })
  return (
    <Modal open={open} title="Messaggio nel canale" onClose={onClose} busy={composer.pending} className="max-w-[570px]">
      <div className="scroll-pane">
        <div className="space-y-3 px-4 pt-4 pb-1 sm:px-5">
          <DirectoryChannelSelect
            directory={writer.directory}
            label="Canale"
            showLabel
            value={composer.channel}
            disabled={composer.pending}
            onChange={(destination) => {
              composer.setDestination(destination)
            }}
            placeholder="Scegli un canale"
          />
          <div className="flex items-center gap-2 text-sm">
            <Avatar {...actor} size="sm" />
            <strong className="min-w-0 truncate font-medium">{actor.name}</strong>
            <span className="text-muted-foreground truncate text-[13px]">@{actor.handle}</span>
          </div>
        </div>
        <Suspense fallback={<ComposerSkeleton />}>
          <DirectMessageField
            {...writer}
            recipient={actor.handle}
            composer={composer}
            onSent={(id, scheduled) => {
              onClose()
              closeNavigation()
              if (id !== undefined && !scheduled) {
                router.push(threadIn(base ?? channelPath(space, composer.channel), id), { scroll: false })
              }
            }}
          />
        </Suspense>
      </div>
    </Modal>
  )
}

interface DirectMessageFieldProps extends Writer {
  recipient: string
  composer: Composer
  onSent: (id: string | undefined, scheduled: boolean) => void
}

const DirectMessageField = ({ recipient, composer, onSent, ...writer }: DirectMessageFieldProps) => {
  const field = useRef<HTMLTextAreaElement>(null)
  const people = peopleIn(use(writer.directory), composer.channel)
  const available = [...people.people, ...people.agents].some(({ handle }) => handle === recipient)
  return (
    <>
      {!available && (
        <div className="px-4 pb-1 sm:px-5">
          <ErrorNote error="Destinatario non disponibile in questo canale." />
        </div>
      )}
      <MessageField
        {...writer}
        composer={composer}
        field={field}
        placeholder={`Scrivi in #${composer.channel}…`}
        className="px-4 sm:px-5"
        autoFocus
        available={available}
        onSent={onSent}
      />
    </>
  )
}

type Composer = ReturnType<typeof useDraft>

const useDraft = ({ channel: initialChannel, re, to }: { channel: string; re?: string; to?: string }) => {
  const space = useSpace()
  const [channel, setChannel] = useState(initialChannel)
  const key = chatDraftKey({ space, channel, re, to })
  const [draft, setDraft] = useState(() => drafts.read(key) ?? EMPTY_CHAT_DRAFT)
  const [shown, show] = useOptimistic(draft)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const change = (patch: Partial<ChatDraft>) => {
    const next = { ...draft, clientId: undefined, ...patch }
    drafts.save(key, next)
    setDraft(next)
    setError(null)
  }
  const setDestination = (nextChannel: string) => {
    const switched = switchChatDraftDestination(drafts, { space, channel, re, to }, nextChannel, draft)
    setChannel(switched.channel)
    setDraft(switched.draft)
    setError(null)
  }
  return {
    key,
    draft: shown,
    channel,
    re,
    to,
    change,
    setDestination,
    error,
    setError,
    pending,
    start,
    clear() {
      drafts.remove(key)
      setDraft(EMPTY_CHAT_DRAFT)
    },
    hide() {
      show(EMPTY_CHAT_DRAFT)
    },
  }
}

const MessageField = ({
  directory,
  scheduledFiles,
  externalSync = true,
  composer,
  field,
  placeholder,
  className,
  autoFocus = false,
  available = true,
  echo,
  onType,
  onSending,
  onSent,
}: Writer & {
  composer: Composer
  field: Field
  placeholder: string
  className: string
  autoFocus?: boolean
  available?: boolean
  echo?: Echo
  onType?: (text: string) => void
  onSending?: () => void
  onSent?: (id: string | undefined, scheduled: boolean) => void
}) => {
  const router = useRouter()
  const space = useSpace()
  const { key, draft, channel, re, to, change, error, setError, pending, start } = composer
  const [sending, addSending] = useOptimistic<Sending[], Sending>([], (list, message) => [...list, message])
  const { text, files, noSync, at, every } = draft
  const audience = useAudience({ directory, channel })
  const menu = useMemo(() => createTriggerMenuController(), [])
  const compositionEnd = useRef(Number.NEGATIVE_INFINITY)
  const confirmsComposition = ({ timeStamp }: { timeStamp: number }) => timeStamp - compositionEnd.current < COMPOSITION_CONFIRM_MS
  const { filesBlocked, scheduleBlocked } = composerScheduleRestriction({
    scheduledFiles,
    filesCount: files.length,
    scheduled: at !== null,
  })
  const canSend = !pending && available && Boolean(text.trim() || files.length)

  const wrap = (marker: string) => {
    const textarea = field.current
    if (!textarea) {
      return
    }
    const { selectionStart, selectionEnd } = textarea
    const value = text.slice(0, selectionStart) + marker + text.slice(selectionStart, selectionEnd) + marker + text.slice(selectionEnd)
    if (value.length > MAX_TEXT) {
      return
    }
    change({ text: value })
    requestAnimationFrame(() => {
      textarea.focus()
      textarea.setSelectionRange(selectionStart + marker.length, selectionEnd + marker.length)
    })
  }

  const submit = () => {
    if (!canSend || menu.isOpen()) {
      return
    }
    const problem = fileProblem(files)
    if (problem !== null) {
      setError(problem)
      return
    }
    const late = at === null ? null : scheduleProblem(at)
    if (late !== null) {
      setError(late)
      return
    }
    const clientId = draft.clientId ?? crypto.randomUUID()
    change({ clientId })
    start(async () => {
      if (echo && at === null) {
        addSending({ clientId, text, files: files.map((file) => file.name) })
        composer.hide()
        onSending?.()
      }
      try {
        const outcome = await sendMessage({
          space,
          channel,
          text,
          re,
          to,
          clientId,
          files,
          noSync,
          ...(at === null ? {} : { at: new Date(at).toISOString(), every: every || undefined }),
        })
        if (!outcome.ok) {
          setError(outcome.error)
          return
        }
        if (drafts.read(key)?.clientId === clientId) {
          drafts.remove(key)
        }
        startTransition(() => {
          composer.clear()
          onSent?.(outcome.id, at !== null)
        })
        if (at === null) {
          const notice = unresolvedMentionsNotice(outcome.unresolvedMentions)
          if (notice !== null) {
            toast(notice)
          }
        } else {
          toast('Messaggio programmato', {
            action: {
              label: 'Vedi',
              onAction: () => {
                router.push(scheduledPath(space))
              },
            },
          })
        }
        requestAnimationFrame(() => field.current?.focus())
      } catch {
        setError(
          at === null
            ? 'Connessione interrotta. Puoi riprovare l’invio.'
            : 'Connessione interrotta. Controlla gli invii programmati prima di riprovare.'
        )
      }
    })
  }

  return (
    <>
      {echo && sending.length > 0 && (
        <Suspense fallback={null}>
          <SendingRows messages={sending} {...echo} />
        </Suspense>
      )}
      <form
        className={cn('safe-bottom shrink-0 px-3 pt-2', className)}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <FileInput
          multiple
          value={files}
          disabled={pending || filesBlocked}
          maxFiles={MAX_FILES}
          maxSize={MAX_FILE_BYTES}
          minSize={1}
          onReject={() => {
            setError(`Allegato non valido. Massimo ${MAX_FILES} file non vuoti, ${MAX_FILES_SIZE} totali.`)
          }}
          onValueChange={(next, details) => {
            const problem = fileProblem(next)
            if (problem === null) {
              change({ files: next })
            } else {
              details.cancel()
              setError(problem)
            }
          }}
        >
          <FileInputDropzone
            pasteTarget={() => field.current}
            className="focus-within:border-ring/75 focus-within:ring-ring/10 data-dragging:border-primary data-dragging:bg-accent relative flex max-h-[50dvh] flex-col overflow-y-auto rounded-2xl border border-[#ccd1dc] bg-white shadow-[0_2px_6px_#0f1f4610] transition-[border-color,box-shadow] focus-within:ring-[3px]"
          >
            {at !== null && <ScheduleBar at={at} every={every} disabled={pending} scheduledFiles={scheduledFiles} onChange={change} />}
            {files.length > 0 && (
              <FileInputList className="flex flex-wrap gap-2 px-3 pt-3" aria-label="Allegati">
                <FileInputItem className="bg-muted flex min-w-0 items-center gap-1.5 rounded-lg border py-1 pr-1 pl-2 text-xs">
                  {({ file }) => (
                    <>
                      <FileText className="text-primary size-4 shrink-0" />
                      <span className="max-w-40 truncate">{file.name}</span>
                      <span className="text-muted-foreground shrink-0">{formatFileSize(file.size, 'it')}</span>
                      <FileInputItemRemove className="icon-btn size-6" aria-label={`Rimuovi ${file.name}`}>
                        <X />
                      </FileInputItemRemove>
                    </>
                  )}
                </FileInputItem>
              </FileInputList>
            )}
            <MentionMenu directory={directory} channel={channel} controller={menu}>
              <TriggerMenuInput
                render={<Textarea />}
                ref={field}
                data-autofocus={autoFocus ? true : undefined}
                aria-label={placeholder}
                aria-describedby={audience.id}
                placeholder={placeholder}
                value={text}
                rows={2}
                maxLength={MAX_TEXT}
                readOnly={pending}
                onChange={(event) => {
                  change({ text: event.target.value })
                  onType?.(event.target.value)
                }}
                onCompositionEnd={(event) => {
                  compositionEnd.current = event.timeStamp
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || confirmsComposition(event) || menu.isOpen() || event.defaultPrevented) {
                    return
                  }
                  if ((event.metaKey || event.ctrlKey) && (event.key === 'b' || event.key === 'i')) {
                    event.preventDefault()
                    wrap(event.key === 'b' ? '**' : '_')
                  }
                  if (event.key !== 'Enter' || event.shiftKey) {
                    return
                  }
                  if (!event.metaKey && !event.ctrlKey && matchMedia('(pointer: coarse)').matches) {
                    return
                  }
                  event.preventDefault()
                  submit()
                }}
                className="[field-sizing:content] max-h-[min(26dvh,240px)] min-h-14 w-full shrink-0 resize-none bg-transparent px-4 pt-3 text-[15px] leading-relaxed outline-none placeholder:text-[#858da2] focus-visible:outline-none"
              />
            </MentionMenu>
            {noSync && <span className="subtle text-primary px-4 pb-1">Solo su T-Board</span>}
            <div className="@container flex flex-wrap items-center gap-0.5 px-2 pb-2">
              {filesBlocked ? (
                <button
                  type="button"
                  className="icon-btn opacity-50"
                  aria-disabled="true"
                  title={FILES_REQUIRE_IMMEDIATE_NOTICE}
                  aria-label="Allega file"
                  disabled={pending}
                  onClick={() => {
                    setError(FILES_REQUIRE_IMMEDIATE_NOTICE)
                  }}
                >
                  <Paperclip />
                </button>
              ) : (
                <FileInputTrigger className="icon-btn" title={`Allega file (${MAX_FILES_SIZE} in totale)`} aria-label="Allega file">
                  <Paperclip />
                </FileInputTrigger>
              )}
              <MentionButton controller={menu} field={field} />
              <span className="bg-border mx-1 hidden h-4 w-px sm:block" />
              <FormatButtons disabled={pending} onFormat={wrap} />
              <NoSyncControl
                externalSync={externalSync}
                noSync={noSync}
                disabled={pending}
                onToggle={() => {
                  change({ noSync: !noSync })
                }}
              />
              {audience.line}
              <SendControls
                draft={draft}
                pending={pending}
                canSend={canSend}
                scheduleBlocked={scheduleBlocked}
                onChange={change}
                onScheduleBlocked={() => {
                  setError(SCHEDULE_REQUIRES_NO_FILES_NOTICE)
                }}
              />
            </div>
          </FileInputDropzone>
        </FileInput>
        {error !== null && (
          <div className="mt-2">
            <ErrorNote error={error} />
          </div>
        )}
      </form>
    </>
  )
}

interface NoSyncButtonProps {
  noSync: boolean
  disabled: boolean
  onToggle: () => void
}

const NoSyncButton = ({ noSync, disabled, onToggle }: NoSyncButtonProps) => (
  <button
    type="button"
    className="icon-btn"
    aria-label="Solo su T-Board"
    title="Escludi dalle sincronizzazioni esterne"
    aria-pressed={noSync}
    disabled={disabled}
    onClick={onToggle}
  >
    <ShieldCheck />
  </button>
)

const NoSyncBoundary = catchError((props: NoSyncButtonProps) => <NoSyncButton {...props} />)

const ResolvedNoSyncButton = ({ externalSync, ...props }: NoSyncButtonProps & { externalSync: Promise<boolean> }) =>
  use(externalSync) ? <NoSyncButton {...props} /> : null

const NoSyncControl = ({ externalSync, ...props }: NoSyncButtonProps & { externalSync: boolean | Promise<boolean> }) => {
  if (props.noSync || externalSync === true) {
    return <NoSyncButton {...props} />
  }
  if (externalSync === false) {
    return null
  }
  return (
    <NoSyncBoundary {...props}>
      <Suspense fallback={null}>
        <ResolvedNoSyncButton {...props} externalSync={externalSync} />
      </Suspense>
    </NoSyncBoundary>
  )
}

interface ScheduleBarProps {
  at: string
  every: ChatDraft['every']
  disabled: boolean
  scheduledFiles: boolean
  onChange: (patch: Partial<ChatDraft>) => void
}

const ScheduleBar = ({ at, every, disabled, scheduledFiles, onChange }: ScheduleBarProps) => (
  <div className="bg-accent/70 text-primary flex flex-wrap items-center gap-1.5 border-b px-3 py-2 text-sm">
    <CalendarClock className="size-4 shrink-0" />
    <input
      aria-label="Data e ora dell’invio"
      type="datetime-local"
      value={at}
      required
      disabled={disabled}
      className="text-foreground min-w-0 flex-1 rounded border bg-white px-2 py-1 text-[13px]"
      onChange={(e) => {
        onChange({ at: e.target.value })
      }}
    />
    <Choice
      label="Ripetizione"
      compact
      className="w-[165px]"
      disabled={disabled}
      value={every}
      items={[{ value: '', label: 'Una volta' }, ...REPEATS.map((repeat) => ({ value: repeat.every, label: repeat.name }))]}
      onChange={(value) => {
        onChange({ every: value })
      }}
    />
    <button
      type="button"
      className="icon-btn"
      aria-label="Rimuovi programmazione"
      disabled={disabled}
      onClick={() => {
        onChange({ at: null, every: '' })
      }}
    >
      <X />
    </button>
    {!scheduledFiles && <p className="text-muted-foreground w-full text-xs">{SCHEDULE_FILES_NOTICE}</p>}
  </div>
)

const FORMATS = [
  ['**', Bold, 'Grassetto'],
  ['_', Italic, 'Corsivo'],
  ['`', Code2, 'Codice'],
] as const

const FormatButtons = ({ disabled, onFormat }: { disabled: boolean; onFormat: (marker: string) => void }) =>
  FORMATS.map(([marker, Icon, title]) => (
    <button
      key={marker}
      className="icon-btn hidden sm:inline-flex"
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={(e) => {
        e.preventDefault()
      }}
      onClick={() => {
        onFormat(marker)
      }}
    >
      <Icon />
    </button>
  ))

interface SendControlsProps {
  draft: ChatDraft
  pending: boolean
  canSend: boolean
  scheduleBlocked: boolean
  onChange: (patch: Partial<ChatDraft>) => void
  onScheduleBlocked: () => void
}

const SendControls = ({ draft, pending, canSend, scheduleBlocked, onChange, onScheduleBlocked }: SendControlsProps) => {
  const { text, at } = draft
  const sendIcon = at === null ? <ArrowUp size={20} strokeWidth={2.6} /> : <CalendarClock size={18} />
  return (
    <div className="ml-auto flex items-center gap-1">
      {text.length >= MAX_TEXT - 150 && <span className="text-muted-foreground font-mono text-xs">{MAX_TEXT - text.length}</span>}
      <button
        type="button"
        className={cn('icon-btn', scheduleBlocked && 'opacity-50')}
        title={scheduleBlocked ? SCHEDULE_REQUIRES_NO_FILES_NOTICE : 'Programma invio'}
        aria-label="Programma invio"
        aria-pressed={at !== null}
        aria-disabled={scheduleBlocked || undefined}
        disabled={pending}
        onClick={() => {
          if (scheduleBlocked) {
            onScheduleBlocked()
            return
          }
          onChange({ at: at === null ? localInput(tomorrow()) : null, every: '' })
        }}
      >
        <Clock3 />
      </button>
      <button
        type="submit"
        className="bg-primary grid size-9 place-items-center rounded-[10px] text-white enabled:hover:bg-[#2946c5] disabled:bg-[#dfe4f8] disabled:text-[#6a7fc6]"
        disabled={!canSend}
        aria-label={at === null ? 'Invia' : 'Conferma invio programmato'}
        title={at === null ? 'Invia' : 'Conferma invio programmato'}
      >
        {pending ? <LoaderCircle size={17} className="animate-spin" /> : sendIcon}
      </button>
    </div>
  )
}

interface Sending {
  clientId: string
  text: string
  files: string[]
}

const SendingRows = ({ messages, place, author }: Echo & { messages: Sending[] }) => {
  const actor = 'then' in author ? use(author) : author
  return (
    <div className="max-h-[40dvh] shrink-0 overflow-y-auto">
      {messages.map(({ clientId, text, files }) => (
        <div key={clientId} aria-busy="true" className={cn(MESSAGE_ROW[place], 'opacity-60')}>
          <Avatar {...actor} />
          <div className="min-w-0 flex-1">
            <p className="mb-1 flex min-h-5 items-center gap-2">
              <span className="truncate text-[15px] leading-5 font-semibold tracking-[-.01em]">{actor.name}</span>
              <span className="text-muted-foreground text-[12px]">Invio in corso…</span>
            </p>
            <MessageBody text={text} />
            {files.length > 0 && <p className="subtle mt-1 truncate">{files.join(', ')}</p>}
          </div>
        </div>
      ))}
    </div>
  )
}

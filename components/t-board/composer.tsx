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
import { useRouter } from 'next/navigation'
import { startTransition, Suspense, useMemo, useOptimistic, useRef, useState, useTransition } from 'react'
import type { RefObject } from 'react'

import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Modal, useDialogState } from '@/components/ui/dialog'
import { draftsFor } from '@/components/ui/drafts'
import { ErrorNote } from '@/components/ui/error-note'
import { MessageBody } from '@/components/ui/message-body'
import { MAX_FILES, MAX_FILE_BYTES, MAX_TEXT } from '@/lib/board/limits'
import { channelPath, SCHEDULED_PATH, threadIn } from '@/lib/channels/routes'
import { peopleIn, unresolvedMentionsNotice } from '@/lib/mentions'
import { sendMessage } from '@/lib/messages/actions'
import { fileProblem, MAX_FILES_SIZE } from '@/lib/messages/attachments'
import { REPEATS, scheduleProblem } from '@/lib/messages/repeats'
import type { Repeat } from '@/lib/messages/repeats'
import type { WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'

import { ChannelSelect } from './channel-select'
import { Choice } from './choice'
import { localInput, tomorrow } from './format'
import { MentionButton, MentionMenu } from './mention-menu'
import { MESSAGE_ROW } from './row-layout'
import type { MessagePlace } from './row-layout'
import { closeNavigation } from './sidebar-nav'
import { ComposerSkeleton } from './skeletons'
import { useView } from './thread-link'
import { signalTyping } from './typing'
import { useChannel, useDirectory, useScheduledFiles, useViewer } from './workspace-data'

interface Draft {
  text: string
  files: File[]
  at: string | null
  every: '' | Repeat
  noSync: boolean
  clientId?: string
  destination?: string
}

const COMPOSITION_CONFIRM_MS = 50

const FORMATS = [
  ['**', Bold, 'Grassetto'],
  ['_', Italic, 'Corsivo'],
  ['`', Code2, 'Codice'],
] as const

const EMPTY: Draft = { text: '', files: [], at: null, every: '', noSync: false }
const drafts = draftsFor<Draft>((draft) => !draft.text && !draft.files.length && (draft.at ?? '') === '' && !draft.noSync)

type Field = RefObject<HTMLTextAreaElement | null>

export const ChannelComposer = ({ channel }: { channel: string }) => (
  <MessageField composer={useDraft({ channel })} className="sm:px-6" echo="feed" />
)

interface ReplyComposerProps {
  channel: string
  thread: string
  field: Field
  onPosted: () => void
}

export const ReplyComposer = ({ channel, thread, field, onPosted }: ReplyComposerProps) => (
  <MessageField composer={useDraft({ channel, re: thread })} field={field} className="sm:px-4" echo="thread" onSending={onPosted} />
)

export const DirectMessageDialog = ({ actor, here = false }: { actor: WorkspaceActor; here?: boolean }) => {
  const { handleClose } = useDialogState()
  const router = useRouter()
  const view = useView()
  const composer = useDraft({ channel: useChannel(), to: actor.handle })
  return (
    <Modal title="Nuovo messaggio" busy={composer.pending} className="max-w-[570px]">
      <div className="scroll-pane">
        <div className="space-y-3 px-4 pt-4 pb-1 sm:px-5">
          <ChannelSelect
            label="Canale"
            showLabel
            value={composer.channel}
            disabled={composer.pending}
            onChange={(destination) => {
              composer.change({ destination })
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
            composer={composer}
            onSent={(id) => {
              handleClose()
              closeNavigation()
              if (id !== undefined) {
                router.push(threadIn(here ? view : channelPath(composer.channel), id), { scroll: false })
              }
            }}
          />
        </Suspense>
      </div>
    </Modal>
  )
}

const DirectMessageField = ({ composer, onSent }: Pick<MessageFieldProps, 'composer' | 'onSent'>) => {
  const { people, agents } = peopleIn(useDirectory(), composer.channel)
  const available = [...people, ...agents].some(({ handle }) => handle === composer.to)
  return (
    <>
      {!available && (
        <div className="px-4 pb-1 sm:px-5">
          <ErrorNote error="Destinatario non disponibile in questo canale." />
        </div>
      )}
      <MessageField composer={composer} className="px-4 sm:px-5" available={available} onSent={onSent} />
    </>
  )
}

type Composer = ReturnType<typeof useDraft>

const useDraft = ({ channel, re, to }: { channel: string; re?: string; to?: string }) => {
  const key = JSON.stringify([channel, re, to])
  const [draft, setDraft] = useState(() => drafts.read(key) ?? EMPTY)
  const [sending, setSending] = useOptimistic<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const change = (patch: Partial<Draft>) => {
    const next = { ...draft, clientId: undefined, ...patch }
    drafts.save(key, next)
    setDraft(next)
    setError(null)
  }
  const target = { key, re, to, channel: draft.destination ?? channel }
  return { ...target, draft: sending ? EMPTY : draft, setDraft, change, sending, setSending, error, setError, pending, start }
}

interface MessageFieldProps {
  composer: Composer
  field?: Field
  className: string
  available?: boolean
  echo?: MessagePlace
  onSending?: () => void
  onSent?: (id?: string) => void
}

const MessageField = ({ composer, field: given, className, available = true, echo, onSending, onSent }: MessageFieldProps) => {
  const router = useRouter()
  const { key, draft, channel, re, to, change, sending, error, setError, pending } = composer
  const { text, files, noSync, at, every } = draft
  const own = useRef<HTMLTextAreaElement>(null)
  const field = given ?? own
  const placeholder = re === undefined ? `Scrivi in #${channel}…` : 'Rispondi nella conversazione…'
  const menu = useMemo(() => createTriggerMenuController(), [])
  const compositionEnd = useRef(Number.NEGATIVE_INFINITY)
  const confirmsComposition = ({ timeStamp }: { timeStamp: number }) => timeStamp - compositionEnd.current < COMPOSITION_CONFIRM_MS
  const filesDisabled = !useScheduledFiles() && at !== null
  const canSend = !pending && available && Boolean(text.trim() || files.length)

  const wrap = (marker: string) => () => {
    const textarea = field.current
    if (textarea && text.length + 2 * marker.length <= MAX_TEXT) {
      const { selectionStart, selectionEnd } = textarea
      change({ text: [text.slice(0, selectionStart), text.slice(selectionStart, selectionEnd), text.slice(selectionEnd)].join(marker) })
      requestAnimationFrame(() => {
        textarea.focus()
        textarea.setSelectionRange(selectionStart + marker.length, selectionEnd + marker.length)
      })
    }
  }

  const submit = () => {
    if (!canSend || menu.isOpen()) {
      return
    }
    const problem = fileProblem(files) ?? (at === null ? null : scheduleProblem(at))
    if (problem !== null) {
      setError(problem)
      return
    }
    const clientId = draft.clientId ?? crypto.randomUUID()
    change({ clientId })
    composer.start(async () => {
      if (echo && at === null) {
        composer.setSending(draft)
        onSending?.()
      }
      try {
        const schedule = at === null ? {} : { at: new Date(at).toISOString(), every: every || undefined }
        const outcome = await sendMessage({ channel, text, re, to, clientId, files, noSync, ...schedule })
        if (!outcome.ok) {
          setError(outcome.error)
          return
        }
        if (drafts.read(key)?.clientId === clientId) {
          drafts.remove(key)
        }
        startTransition(() => {
          composer.setDraft(EMPTY)
          onSent?.(at === null ? outcome.id : undefined)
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
                router.push(SCHEDULED_PATH)
              },
            },
          })
        }
        requestAnimationFrame(() => field.current?.focus())
      } catch {
        const advice = at === null ? 'Puoi riprovare l’invio.' : 'Controlla gli invii programmati prima di riprovare.'
        setError(`Connessione interrotta. ${advice}`)
      }
    })
  }

  return (
    <>
      {echo && sending && (
        <Suspense fallback={null}>
          <SendingRow message={sending} place={echo} />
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
          disabled={pending || filesDisabled}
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
            {at !== null && <ScheduleBar at={at} composer={composer} />}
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
            <MentionMenu channel={channel} controller={menu}>
              <TriggerMenuInput
                render={<Textarea />}
                ref={field}
                data-autofocus={to === undefined ? undefined : true}
                aria-label={placeholder}
                placeholder={placeholder}
                value={text}
                rows={2}
                maxLength={MAX_TEXT}
                readOnly={pending}
                onChange={({ target: { value } }) => {
                  change({ text: value })
                  if (re !== undefined && !noSync && (at ?? '') === '' && value.trim()) {
                    signalTyping(channel, re)
                  }
                }}
                onCompositionEnd={(event) => {
                  compositionEnd.current = event.timeStamp
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || confirmsComposition(event) || menu.isOpen() || event.defaultPrevented) {
                    return
                  }
                  const command = event.metaKey || event.ctrlKey
                  if (command && (event.key === 'b' || event.key === 'i')) {
                    event.preventDefault()
                    wrap(event.key === 'b' ? '**' : '_')()
                  }
                  if (event.key === 'Enter' && !event.shiftKey && (command || !matchMedia('(pointer: coarse)').matches)) {
                    event.preventDefault()
                    submit()
                  }
                }}
                className="[field-sizing:content] max-h-[min(26dvh,240px)] min-h-14 w-full shrink-0 resize-none bg-transparent px-4 pt-3 text-[15px] leading-relaxed outline-none placeholder:text-[#858da2] focus-visible:outline-none"
              />
            </MentionMenu>
            {noSync && <span className="subtle text-primary px-4 pb-1">Solo su T-Board</span>}
            <div className="flex flex-wrap items-center gap-0.5 px-2 pb-2">
              <FileInputTrigger
                className="icon-btn"
                title={filesDisabled ? 'Allegati solo per invio immediato' : `Allega file (${MAX_FILES_SIZE} in totale)`}
                aria-label="Allega file"
              >
                <Paperclip />
              </FileInputTrigger>
              <MentionButton controller={menu} field={field} />
              <span className="bg-border mx-1 hidden h-4 w-px sm:block" />
              {FORMATS.map(([marker, Icon, title]) => (
                <Button
                  icon={Icon}
                  key={marker}
                  className="hidden sm:inline-flex"
                  title={title}
                  disabled={pending}
                  onMouseDown={(event) => {
                    event.preventDefault()
                  }}
                  onClick={wrap(marker)}
                />
              ))}
              <Button
                icon={ShieldCheck}
                aria-label="Solo su T-Board"
                title="Escludi dalle sincronizzazioni esterne"
                aria-pressed={noSync}
                disabled={pending}
                onClick={() => {
                  change({ noSync: !noSync })
                }}
              />
              <SendControls composer={composer} canSend={canSend} />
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

const ScheduleBar = ({ at, composer: { draft, pending, change } }: { at: string; composer: Composer }) => (
  <div className="bg-accent/70 text-primary flex flex-wrap items-center gap-1.5 border-b px-3 py-2 text-sm">
    <CalendarClock className="size-4 shrink-0" />
    <input
      aria-label="Data e ora dell’invio"
      type="datetime-local"
      value={at}
      required
      disabled={pending}
      className="text-foreground min-w-0 flex-1 rounded border bg-white px-2 py-1 text-[13px]"
      onChange={(event) => {
        change({ at: event.target.value })
      }}
    />
    <Choice
      label="Ripetizione"
      compact
      className="w-[165px]"
      disabled={pending}
      value={draft.every}
      items={[{ value: '', label: 'Una volta' }, ...REPEATS.map((repeat) => ({ value: repeat.every, label: repeat.name }))]}
      onChange={(every) => {
        change({ every })
      }}
    />
    <Button
      icon={X}
      aria-label="Rimuovi programmazione"
      disabled={pending}
      onClick={() => {
        change({ at: null, every: '' })
      }}
    />
  </div>
)

const SendControls = ({ composer: { draft, pending, change }, canSend }: { composer: Composer; canSend: boolean }) => {
  const { text, files, at } = draft
  const scheduleDisabled = !useScheduledFiles() && files.length > 0
  const label = at === null ? 'Invia' : 'Conferma invio programmato'
  const sendIcon = at === null ? <ArrowUp size={20} strokeWidth={2.6} /> : <CalendarClock size={18} />
  return (
    <div className="ml-auto flex items-center gap-1">
      {text.length >= MAX_TEXT - 150 && <span className="text-muted-foreground font-mono text-xs">{MAX_TEXT - text.length}</span>}
      <Button
        icon={Clock3}
        title={scheduleDisabled ? 'Programmazione solo senza allegati' : 'Programma invio'}
        aria-label="Programma invio"
        aria-pressed={at !== null}
        disabled={pending || scheduleDisabled}
        onClick={() => {
          change({ at: at === null ? localInput(tomorrow()) : null, every: '' })
        }}
      />
      <button
        type="submit"
        className="bg-primary grid size-9 place-items-center rounded-[10px] text-white enabled:hover:bg-[#2946c5] disabled:bg-[#dfe4f8] disabled:text-[#6a7fc6]"
        disabled={!canSend}
        aria-label={label}
        title={label}
      >
        {pending ? <LoaderCircle size={17} className="animate-spin" /> : sendIcon}
      </button>
    </div>
  )
}

const SendingRow = ({ message: { text, files }, place }: { message: Draft; place: MessagePlace }) => {
  const actor = useViewer()
  return (
    <div className="max-h-[40dvh] shrink-0 overflow-y-auto">
      <div aria-busy="true" className={cn(MESSAGE_ROW[place], 'opacity-60')}>
        <Avatar {...actor} />
        <div className="min-w-0 flex-1">
          <p className="mb-1 flex min-h-5 items-center gap-2">
            <span className="truncate text-[15px] leading-5 font-semibold tracking-[-.01em]">{actor.name}</span>
            <span className="text-muted-foreground text-[12px]">Invio in corso…</span>
          </p>
          <MessageBody text={text} />
          {files.length > 0 && <p className="subtle mt-1 truncate">{files.map((file) => file.name).join(', ')}</p>}
        </div>
      </div>
    </div>
  )
}

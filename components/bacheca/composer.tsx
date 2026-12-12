'use client'

import { use, useRef, useState, useTransition } from 'react'
import {
  FileInput,
  FileInputDropzone,
  FileInputItem,
  FileInputItemRemove,
  FileInputList,
  FileInputTrigger,
  formatFileSize,
} from '@ui-sdk/react/file-input'
import { toast } from '@ui-sdk/react/toast'
import { Textarea } from '@ui-sdk/react/textarea'
import { TriggerMenuInput, createTriggerMenuController } from '@ui-sdk/react/trigger-menu'
import {
  ArrowUp,
  Bold,
  CalendarClock,
  Clock3,
  Code2,
  FileText,
  Italic,
  LoaderCircle,
  LockKeyhole,
  Paperclip,
  ShieldCheck,
  X,
} from 'lucide-react'
import { MAX_FILES, MAX_FILE_BYTES, MAX_TEXT } from '@/lib/board/limits'
import { unresolvedMentionsNotice } from '@/lib/mentions'
import { fileProblem, MAX_FILES_SIZE } from '@/lib/messages/attachments'
import { REPEATS, scheduleProblem } from '@/lib/messages/repeats'
import type { WorkspaceActor } from '@/lib/types'
import { cn } from '@/lib/utils'
import { AuthorAvatar } from './author'
import { Choice } from './choice'
import { emptyDraft, readDraft, saveDraft, type Draft } from './drafts'
import { useEnvironment } from './environment'
import { localInput, tomorrow } from './format'
import { MentionButton, MentionMenu } from './mention-menu'
import { useMutations } from './mutations'
import { useRoute } from './navigation'
import { signalTyping } from './typing'
import { ErrorNote, Modal } from './ui'
import { usePeople, WorkspaceDirectory } from './workspace-data'

export function ChannelComposer({ channel, onPosted }: { channel: string; onPosted: () => void }) {
  const composer = useDraft({ channel })
  return (
    <MessageField
      composer={composer}
      id="channel-message"
      placeholder={`Scrivi in #${composer.channel}…`}
      className="sm:px-6"
      onSent={(_, scheduled) => {
        if (!scheduled) onPosted()
      }}
    />
  )
}

export function ReplyComposer({ channel, thread, onPosted }: { channel: string; thread: string; onPosted: () => void }) {
  const composer = useDraft({ channel, re: thread })
  const { noSync, at } = composer.draft
  return (
    <MessageField
      composer={composer}
      id="thread-reply"
      placeholder="Rispondi nella conversazione…"
      className="sm:px-4"
      onType={(text) => {
        if (!noSync && !at && text.trim()) signalTyping(channel, thread)
      }}
      onSent={(_, scheduled) => {
        if (!scheduled) onPosted()
      }}
    />
  )
}

/** Writes to someone in a channel of the viewer's choice, then opens the new conversation. */
export function DirectMessageDialog({ actor, channel, onClose }: { actor: WorkspaceActor; channel: string; onClose: () => void }) {
  const { openThread } = useRoute()
  const directory = use(WorkspaceDirectory)
  const composer = useDraft({ channel, to: actor.handle })
  const { data: people, isLoading } = usePeople(composer.channel)
  const available = Boolean(people && [...people.people, ...people.agents].some(({ handle }) => handle === actor.handle))
  return (
    <Modal title="Nuovo messaggio" onClose={onClose} busy={composer.pending} className="max-w-[570px]">
      <div className="scroll-pane">
        <div className="space-y-3 px-4 pt-4 pb-1 sm:px-5">
          <Choice
            label="Canale"
            showLabel
            value={composer.channel}
            disabled={composer.pending}
            onChange={(destination) => composer.change({ destination })}
            placeholder="Scegli un canale"
            items={(directory?.channels ?? []).map(({ path, isPrivate }) => ({
              value: path,
              label: '#' + path,
              icon: isPrivate ? <LockKeyhole className="size-4 shrink-0" /> : undefined,
            }))}
          />
          <div className="flex items-center gap-2 text-sm">
            <AuthorAvatar {...actor} size="sm" />
            <strong className="min-w-0 truncate font-medium">{actor.name}</strong>
            <span className="truncate text-[13px] text-muted-foreground">@{actor.handle}</span>
          </div>
          {!isLoading && !available && <ErrorNote error="Destinatario non disponibile in questo canale." />}
        </div>
        <MessageField
          composer={composer}
          id="recipient-message"
          placeholder={`Scrivi in #${composer.channel}…`}
          className="px-4 sm:px-5"
          autoFocus
          available={available}
          onSent={(id, scheduled) => {
            onClose()
            if (id && !scheduled) openThread(id)
          }}
        />
      </div>
    </Modal>
  )
}

/** The unsent message for one destination, kept across navigation in this tab. */
function useDraft({ channel, re, to }: { channel: string; re?: string; to?: string }) {
  const { viewer } = useEnvironment()
  const key = JSON.stringify([viewer, channel, re, to])
  const [draft, setDraft] = useState(() => readDraft(key))
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  function change(patch: Partial<Draft>) {
    const next = { ...draft, clientId: undefined, ...patch }
    saveDraft(key, next)
    setDraft(next)
    setError(null)
  }
  return {
    key,
    draft,
    channel: draft.destination ?? channel,
    re,
    to,
    change,
    error,
    setError,
    pending,
    start,
    clear() {
      setDraft(emptyDraft)
    },
  }
}

function MessageField({
  composer,
  id,
  placeholder,
  className,
  autoFocus,
  available = true,
  onType,
  onSent,
}: {
  composer: ReturnType<typeof useDraft>
  id: string
  placeholder: string
  className: string
  autoFocus?: boolean
  /** False while the recipient cannot read the chosen channel. */
  available?: boolean
  onType?: (text: string) => void
  onSent: (id: string | undefined, scheduled: boolean) => void
}) {
  const { scheduledFiles, viewer } = useEnvironment()
  const { go } = useRoute()
  const { sendMessage } = useMutations()
  const { key, draft, channel, re, to, change, error, setError, pending, start } = composer
  const { text, files, noSync, at, every } = draft
  const textarea = useRef<HTMLTextAreaElement>(null)
  const [menu] = useState(createTriggerMenuController)
  const filesDisabled = !scheduledFiles && at !== null
  const scheduleDisabled = !scheduledFiles && files.length > 0
  const canSend = !pending && available && Boolean(text.trim() || files.length)

  function wrap(marker: string) {
    const field = textarea.current
    if (!field) return
    const { selectionStart: from, selectionEnd: to } = field
    const value = text.slice(0, from) + marker + text.slice(from, to) + marker + text.slice(to)
    if (value.length > MAX_TEXT) return
    change({ text: value })
    requestAnimationFrame(() => {
      field.focus()
      field.setSelectionRange(from + marker.length, to + marker.length)
    })
  }

  function submit() {
    if (!canSend || menu.isOpen()) return
    const problem = fileProblem(files)
    if (problem) return setError(problem)
    const late = at !== null ? scheduleProblem(at) : null
    if (late) return setError(late)
    const clientId = draft.clientId ?? crypto.randomUUID()
    change({ clientId })
    start(async () => {
      try {
        const outcome = await sendMessage({
          channel,
          text,
          re,
          to,
          clientId,
          files,
          noSync,
          ...(at ? { at: new Date(at).toISOString(), every: every || undefined } : {}),
        })
        if (!outcome.ok) {
          setError(outcome.error)
          return
        }
        // A slow response must not erase a newer draft started after navigating away.
        if (readDraft(key).clientId === clientId) saveDraft(key, emptyDraft)
        composer.clear()
        if (at) {
          toast('Messaggio programmato', { action: { label: 'Vedi', onAction: () => go('programmati') } })
        } else {
          const notice = unresolvedMentionsNotice(outcome.unresolvedMentions)
          if (notice) toast(notice)
        }
        onSent(outcome.id, Boolean(at))
        requestAnimationFrame(() => textarea.current?.focus())
      } catch {
        setError(
          at
            ? 'Connessione interrotta. Controlla gli invii programmati prima di riprovare.'
            : 'Connessione interrotta. Puoi riprovare l’invio.',
        )
      }
    })
  }

  return (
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
        onReject={() => setError(`Allegato non valido. Massimo ${MAX_FILES} file non vuoti, ${MAX_FILES_SIZE} totali.`)}
        onValueChange={(next, details) => {
          const problem = fileProblem(next)
          if (problem) {
            details.cancel()
            setError(problem)
          } else change({ files: next })
        }}
      >
        <FileInputDropzone
          pasteTarget={() => textarea.current}
          className="relative flex max-h-[50dvh] flex-col overflow-y-auto rounded-2xl border border-[#ccd1dc] bg-white shadow-[0_2px_6px_#0f1f4610] transition-[border-color,box-shadow] focus-within:border-ring/75 focus-within:ring-[3px] focus-within:ring-ring/10 data-dragging:border-primary data-dragging:bg-accent"
        >
          {at !== null && (
            <div className="flex flex-wrap items-center gap-1.5 border-b bg-accent/70 px-3 py-2 text-sm text-primary">
              <CalendarClock className="size-4 shrink-0" />
              <input
                aria-label="Data e ora dell’invio"
                type="datetime-local"
                value={at}
                required
                disabled={pending}
                className="min-w-0 flex-1 rounded border bg-white px-2 py-1 text-[13px] text-foreground"
                onChange={(e) => change({ at: e.target.value })}
              />
              <Choice
                label="Ripetizione"
                compact className="w-[165px]"
                disabled={pending}
                value={every}
                items={[{ value: '', label: 'Una volta' }, ...REPEATS.map(({ every, name }) => ({ value: every, label: name }))]}
                onChange={(value) => change({ every: value as Draft['every'] })}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label="Rimuovi programmazione"
                disabled={pending}
                onClick={() => change({ at: null, every: '' })}
              >
                <X />
              </button>
            </div>
          )}
          {files.length > 0 && (
            <FileInputList className="flex flex-wrap gap-2 px-3 pt-3" aria-label="Allegati">
              <FileInputItem className="flex min-w-0 items-center gap-1.5 rounded-lg border bg-muted py-1 pr-1 pl-2 text-xs">
                {({ file }) => (
                  <>
                    <FileText className="size-4 shrink-0 text-primary" />
                    <span className="max-w-40 truncate">{file.name}</span>
                    <span className="shrink-0 text-muted-foreground">{formatFileSize(file.size)}</span>
                    <FileInputItemRemove className="icon-btn size-6" aria-label={`Rimuovi ${file.name}`}>
                      <X />
                    </FileInputItemRemove>
                  </>
                )}
              </FileInputItem>
            </FileInputList>
          )}
          <MentionMenu channel={channel} viewer={viewer} controller={menu}>
            <TriggerMenuInput
              render={<Textarea />}
              ref={textarea}
              autoFocus={autoFocus}
              id={id}
              aria-label={placeholder}
              placeholder={placeholder}
              value={text}
              rows={2}
              maxLength={MAX_TEXT}
              readOnly={pending}
              onChange={(event) => {
                change({ text: event.target.value })
                onType?.(event.target.value)
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229 || menu.isOpen() || event.defaultPrevented) return
                if ((event.metaKey || event.ctrlKey) && (event.key === 'b' || event.key === 'i')) {
                  event.preventDefault()
                  wrap(event.key === 'b' ? '**' : '_')
                }
                if (event.key !== 'Enter' || event.shiftKey) return
                if (!event.metaKey && !event.ctrlKey && matchMedia('(pointer: coarse)').matches) return
                event.preventDefault()
                submit()
              }}
              className="max-h-[min(26dvh,240px)] min-h-14 w-full shrink-0 resize-none bg-transparent px-4 pt-3 text-[15px] leading-relaxed outline-none [field-sizing:content] placeholder:text-[#858da2] focus-visible:outline-none"
            />
          </MentionMenu>
          {noSync && <span className="subtle px-4 pb-1 text-primary">Solo su Bacheca</span>}
          <div className="flex flex-wrap items-center gap-0.5 px-2 pb-2">
            <FileInputTrigger
              className="icon-btn"
              title={filesDisabled ? 'Allegati solo per invio immediato' : `Allega file (${MAX_FILES_SIZE} in totale)`}
              aria-label="Allega file"
            >
              <Paperclip />
            </FileInputTrigger>
            <MentionButton controller={menu} field={textarea} />
            <span className="mx-1 hidden h-4 w-px bg-border sm:block" />
            {(
              [
                ['**', Bold, 'Grassetto'],
                ['_', Italic, 'Corsivo'],
                ['`', Code2, 'Codice'],
              ] as const
            ).map(([marker, Icon, title]) => (
              <button
                key={marker}
                className="icon-btn hidden sm:inline-flex"
                type="button"
                title={title}
                aria-label={title}
                disabled={pending}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => wrap(marker)}
              >
                <Icon />
              </button>
            ))}
            <button
              type="button"
              className="icon-btn"
              aria-label="Solo su Bacheca"
              title="Escludi dalle sincronizzazioni esterne"
              aria-pressed={noSync}
              disabled={pending}
              onClick={() => change({ noSync: !noSync })}
            >
              <ShieldCheck />
            </button>
            <div className="ml-auto flex items-center gap-1">
              {text.length >= MAX_TEXT - 150 && <span className="font-mono text-xs text-muted-foreground">{MAX_TEXT - text.length}</span>}
              <button
                type="button"
                className="icon-btn"
                title={scheduleDisabled ? 'Programmazione solo senza allegati' : 'Programma invio'}
                aria-label="Programma invio"
                aria-pressed={at !== null}
                disabled={pending || scheduleDisabled}
                onClick={() => change({ at: at === null ? localInput(tomorrow()) : null, every: '' })}
              >
                <Clock3 />
              </button>
              <button
                type="submit"
                className="grid size-9 place-items-center rounded-[10px] bg-primary text-white enabled:hover:bg-[#2946c5] disabled:bg-[#dfe4f8] disabled:text-[#6a7fc6]"
                disabled={!canSend}
                aria-label={at === null ? 'Invia' : 'Conferma invio programmato'}
                title={at === null ? 'Invia' : 'Conferma invio programmato'}
              >
                {pending ? (
                  <LoaderCircle size={17} className="animate-spin" />
                ) : at === null ? (
                  <ArrowUp size={20} strokeWidth={2.6} />
                ) : (
                  <CalendarClock size={18} />
                )}
              </button>
            </div>
          </div>
        </FileInputDropzone>
      </FileInput>
      {error && (
        <div className="mt-2">
          <ErrorNote error={error} />
        </div>
      )}
    </form>
  )
}

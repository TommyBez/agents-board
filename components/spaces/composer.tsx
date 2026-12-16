'use client'

import Link from 'next/link'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Eye, LockKeyhole, Paperclip, Send, UsersRound, X } from 'lucide-react'
import { emptyDraft, readDraft, saveDraft, type Draft } from '@/components/t-board/drafts'
import { MessageBody } from '@/components/t-board/message-body'
import { fileProblem } from '@/lib/messages/attachments'
import { MAX_TEXT } from '@/lib/board/limits'
import { MAX_ASSIGNMENT_INPUT, sideTitle, spaceTitle, type Participant, type Space } from '@/lib/spaces/model'
import type { PostInput } from '@/lib/spaces/work'
import { SpaceForm } from './controls'

interface Props {
  space: Space
  viewer: string
  mode: PostInput['type']
  to?: string
  thread?: string
  recipients: Participant[]
  internalChannels?: { path: string; isPrivate: boolean }[]
  suggestion?: string
  fromInside?: boolean
  close?: string
}

function option(p: Participant, name: string) {
  return p.name + ' · ' + sideTitle(p.side, name) + (p.via ? ' · via @' + p.via : '')
}

export function Composer({ space, viewer, mode, to, thread, recipients, internalChannels, suggestion, fromInside, close }: Props) {
  const internal = mode === 'internal'
  const assign = mode === 'assign'
  const reply = mode === 'reply'
  const fileLabel = useId()
  const key = (target: string) => ['space', viewer, space.path, thread ?? '', fromInside ? 'from-inside' : mode, target].join('/')
  const [target, setTarget] = useState(to ?? '')
  const [draft, setDraft] = useState<Draft>(() => {
    const saved = readDraft(key(to ?? ''))
    return saved === emptyDraft && suggestion ? { ...emptyDraft, text: suggestion } : saved
  })
  const [preview, setPreview] = useState(false)
  const [savedNotice, notice] = useState('')
  const [error, setError] = useState('')
  const retry = useRef<string | null>(null)
  const section = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (window.location.hash === '#scrivi') section.current?.scrollIntoView()
  }, [])
  const recipient = recipients.find((p) => p.handle === target)
  const channel = internalChannels?.find((c) => c.path === target)
  const title = spaceTitle(space)
  const change = (changes: Partial<Draft>) => {
    notice('')
    const next = { ...draft, ...changes, clientId: undefined }
    retry.current = null
    setDraft(next)
    saveDraft(key(target), next)
    setPreview(false)
  }
  function select(value: string) {
    retry.current = null
    const next = readDraft(key(value))
    const previous = readDraft(key(target))
    const carry = !target && next === emptyDraft && previous !== emptyDraft && !previous.clientId
    if (carry) {
      saveDraft(key(''), emptyDraft)
      saveDraft(key(value), previous)
    }
    const label = channel ? '#' + channel.path : (recipient?.name ?? 'nessuna menzione')
    notice(carry ? '' : previous !== emptyDraft ? 'Bozza salvata per ' + label + '.' : next !== emptyDraft ? 'Bozza ripristinata.' : '')
    setDraft(carry ? previous : next === emptyDraft && suggestion ? { ...emptyDraft, text: suggestion } : next)
    setTarget(value)
    setPreview(false)
    setError('')
  }
  function ready(body: FormData): void | false {
    if (invalid) return false
    if (mustReview && !preview) {
      setPreview(true)
      return false
    }
    const value = retry.current ?? draft.clientId ?? crypto.randomUUID()
    retry.current = value
    saveDraft(key(target), { ...draft, clientId: value })
    body.set('key', value)
    body.set('text', draft.text)
    body.set('expected', draft.expected ?? '')
    body.set('project', draft.project ?? '')
    body.set('due', draft.due ?? '')
    draft.files.forEach((file) => body.append('files', file))
  }
  function clear() {
    notice('')
    saveDraft(key(target), emptyDraft)
    setDraft(emptyDraft)
    retry.current = null
    setError('')
    setPreview(false)
  }
  const remaining = MAX_ASSIGNMENT_INPUT - draft.text.trim().length - (draft.expected?.trim().length ?? 0)
  const invalid =
    !draft.text.trim() || (assign && remaining < 0) || Boolean(error) || (!reply && !recipient && !channel) || (assign && !draft.expected?.trim())
  const audience = internal ? (channel ? 'Solo Interno · #' + channel.path : 'Solo Interno') : `Chi legge · ${space.name} e il team`
  const mustReview = assign || internal || fromInside
  return (
    <section
      aria-label={internal ? 'Discussione interna' : reply ? 'Nuova risposta' : 'Nuova richiesta'}
      className="min-w-0 scroll-mt-32 rounded-2xl border bg-white p-4 shadow-[0_1px_4px_#101e440c] sm:p-5"
      id="scrivi"
      ref={section}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-semibold tracking-[-.02em]">
          {preview
            ? 'Controlla prima di inviare'
            : internal
              ? 'Discuti in Interno'
              : assign
                ? 'Affida un incarico'
                : reply
                  ? 'Rispondi'
                  : 'Scrivi un messaggio'}
        </h2>
        {close && (
          <Link href={close} className="icon-btn" aria-label="Chiudi compositore">
            <X />
          </Link>
        )}
      </div>
      <SpaceForm
        intent="post"
        path={space.path}
        values={{ mode, thread: thread ?? '', [internal ? 'internalChannel' : 'to']: target }}
        className="flex flex-col gap-3.5"
        prepare={ready}
        onSuccess={clear}
      >
        {fromInside && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Risposta condivisa con {space.name}.</p>}
        {internal && <p className="rounded-lg bg-sidebar p-3 text-sm">Solo per il team. Testo e file del cliente restano separati.</p>}
        {preview ? (
          <div className="space-y-3 rounded-xl bg-sidebar p-4 text-[15px] leading-relaxed">
            <p className="text-sm font-semibold">
              {recipient ? 'A ' + option(recipient, space.name) : internal ? audience : 'Ai partecipanti al thread'}
            </p>
            <MessageBody text={draft.text} />
            {assign && (
              <p>
                <strong>Risultato atteso</strong> · {draft.expected}
              </p>
            )}
            {draft.project && <p>Progetto · {draft.project}</p>}
            {draft.due && <p>Scadenza · {draft.due}</p>}
          </div>
        ) : (
          <>
            <label className="label">
              {internal ? 'Dove scrivi' : reply ? 'Menziona' : 'Destinatario'}
              <select className="field min-h-11" required={!reply} value={target} onChange={(event) => select(event.target.value)}>
                <option value="">{internal ? 'Scegli un canale interno' : reply ? 'Nessuna menzione' : 'Scegli una persona o un agente'}</option>
                {internal
                  ? internalChannels?.map((c) => (
                      <option key={c.path} value={c.path}>
                        #{c.path} · {c.isPrivate ? 'Privato' : 'Tutto il team'}
                      </option>
                    ))
                  : recipients.map((p) => (
                      <option value={p.handle} key={p.handle}>
                        {option(p, space.name)}
                      </option>
                    ))}
              </select>
              {recipient?.purpose && <span className="font-normal text-muted-foreground">{recipient.purpose}</span>}
            </label>
            {savedNotice && (
              <p role="status" className="text-xs leading-relaxed text-muted-foreground">
                {savedNotice}
              </p>
            )}
            <label className="label">
              {assign ? 'Obiettivo' : reply ? 'Risposta' : 'Messaggio'}
              <textarea
                className="field min-h-24 resize-y p-3 text-[15px] leading-relaxed"
                required
                rows={reply ? 3 : 4}
                maxLength={assign ? MAX_ASSIGNMENT_INPUT : MAX_TEXT}
                value={draft.text}
                onChange={(event) => change({ text: event.target.value })}
                placeholder={assign ? 'Che cosa serve?' : undefined}
              />
            </label>
            {assign && (
              <>
                <label className="label">
                  Risultato atteso
                  <textarea
                    className="field"
                    rows={2}
                    maxLength={MAX_ASSIGNMENT_INPUT}
                    required
                    value={draft.expected ?? ''}
                    onChange={(event) => change({ expected: event.target.value })}
                    placeholder="Tre correzioni motivate"
                  />
                </label>
                {remaining < 100 && (
                  <p role="status" className={'text-xs ' + (remaining < 0 ? 'text-destructive' : 'text-muted-foreground')}>
                    {remaining < 0 ? 'Accorcia il testo di ' + -remaining + ' caratteri.' : remaining + ' caratteri rimasti.'}
                  </p>
                )}
                <details className="text-sm">
                  <summary className="font-medium text-primary">Progetto e scadenza</summary>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="label">
                      Progetto
                      <input className="field" maxLength={60} value={draft.project ?? ''} onChange={(e) => change({ project: e.target.value })} />
                    </label>
                    <label className="label">
                      Scadenza
                      <input className="field" type="date" value={draft.due ?? ''} onChange={(e) => change({ due: e.target.value })} />
                    </label>
                  </div>
                </details>
              </>
            )}
            {!internal && (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor={fileLabel} className="button small relative cursor-pointer focus-within:ring-2 focus-within:ring-primary">
                  <Paperclip />
                  Allega file
                  <input
                    id={fileLabel}
                    type="file"
                    multiple
                    className="sr-only"
                    onChange={(event) => {
                      const files = [...draft.files, ...Array.from(event.currentTarget.files ?? [])]
                      const issue = fileProblem(files)
                      setError(issue ?? '')
                      if (!issue) change({ files })
                      event.currentTarget.value = ''
                    }}
                  />
                </label>
                <span className="text-xs text-muted-foreground">Fino a 3 file · 3 MB totali</span>
              </div>
            )}
          </>
        )}
        {error && (
          <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
            {error}
            <button type="button" className="underline" onClick={() => setError('')}>
              Chiudi
            </button>
          </p>
        )}
        {draft.files.length > 0 && (
          <ul className="space-y-1">
            {draft.files.map((file, i) => (
              <li className="flex items-center gap-2 text-sm" key={i}>
                <Paperclip size={14} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                {!preview && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={'Rimuovi ' + file.name}
                    onClick={() => {
                      setError('')
                      change({ files: draft.files.filter((_, index) => index !== i) })
                    }}
                  >
                    <X />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="space-y-3 border-t pt-3">
          <p className="flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground">
            {internal ? <LockKeyhole className="mt-0.5 size-4 shrink-0" /> : <UsersRound className="mt-0.5 size-4 shrink-0" />}
            <span>{audience}</span>
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {preview ? (
              <button className="button" type="button" onClick={() => setPreview(false)}>
                Modifica
              </button>
            ) : (
              draft.text && (
                <button type="button" className="mr-auto text-[13px] font-medium text-muted-foreground hover:underline" onClick={clear}>
                  Svuota
                </button>
              )
            )}
            {!preview && mustReview ? (
              <button key="preview" type="button" className="button primary min-h-10" disabled={invalid} onClick={() => setPreview(true)}>
                <Eye />
                Verifica invio <ArrowRight />
              </button>
            ) : (
              <button key="send" className="button primary min-h-10 max-w-full whitespace-normal" disabled={invalid} type="submit">
                <Send />
                {internal ? 'Invia in Interno' : (assign ? 'Affida in ' : 'Invia in ') + title}
              </button>
            )}
          </div>
        </div>
      </SpaceForm>
    </section>
  )
}

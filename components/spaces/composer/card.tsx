'use client'

import Link from 'next/link'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { ArrowRight, Eye, Send, X, type LucideIcon } from 'lucide-react'
import { MessageBody } from '@/components/ui/message-body'
import type { ActionResult } from '@/lib/action-result'
import { WRITE_ANCHOR } from '@/lib/spaces/routes'
import { SpaceForm } from '../space-form'
import { AttachedFiles } from './attachments'
import type { SpaceDraft } from './draft'

interface ComposerCardProps {
  label: string
  title: string
  close?: string
  draft: SpaceDraft
  action: () => Promise<ActionResult>
  complete: boolean
  warning?: ReactNode
  review?: { to: string; details?: ReactNode }
  audience: { icon: LucideIcon; text: string }
  send: string
  children: ReactNode
}

export function ComposerCard({ label, title, close, draft, action, complete, warning, review, audience, send, children }: ComposerCardProps) {
  const section = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (window.location.hash === '#' + WRITE_ANCHOR) section.current?.scrollIntoView()
  }, [])
  const { reviewing } = draft
  const disabled = !draft.text.trim() || !complete || draft.problem !== ''
  return (
    <section
      aria-label={label}
      className="min-w-0 scroll-mt-32 rounded-2xl border bg-white p-4 shadow-[0_1px_4px_#101e440c] sm:p-5"
      id={WRITE_ANCHOR}
      ref={section}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-semibold tracking-[-.02em]">{reviewing ? 'Controlla prima di inviare' : title}</h2>
        {close && (
          <Link href={close} className="icon-btn" aria-label="Chiudi compositore">
            <X />
          </Link>
        )}
      </div>
      <SpaceForm action={action} onDone={draft.sent} className="flex flex-col gap-3.5">
        {warning}
        {reviewing ? (
          <div className="space-y-3 rounded-xl bg-sidebar p-4 text-[15px] leading-relaxed">
            <p className="text-sm font-semibold">{review?.to}</p>
            <MessageBody text={draft.text} />
            {review?.details}
          </div>
        ) : (
          children
        )}
        {draft.problem && (
          <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
            {draft.problem}
            <button type="button" className="underline" onClick={draft.dismissProblem}>
              Chiudi
            </button>
          </p>
        )}
        <AttachedFiles draft={draft} />
        <div className="space-y-3 border-t pt-3">
          <p className="flex items-start gap-2 text-[13px] leading-relaxed text-muted-foreground">
            <audience.icon className="mt-0.5 size-4 shrink-0" />
            <span>{audience.text}</span>
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {reviewing ? (
              <button className="button" type="button" onClick={() => draft.review(false)}>
                Modifica
              </button>
            ) : (
              draft.text && (
                <button type="button" className="mr-auto text-[13px] font-medium text-muted-foreground hover:underline" onClick={draft.clear}>
                  Svuota
                </button>
              )
            )}
            {review && !reviewing ? (
              <button key="review" type="button" className="button primary min-h-10" disabled={disabled} onClick={() => draft.review(true)}>
                <Eye />
                Verifica invio <ArrowRight />
              </button>
            ) : (
              <button key="send" className="button primary min-h-10 max-w-full whitespace-normal" disabled={disabled} type="submit">
                <Send />
                {send}
              </button>
            )}
          </div>
        </div>
      </SpaceForm>
    </section>
  )
}

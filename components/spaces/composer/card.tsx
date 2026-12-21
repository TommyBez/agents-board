import { ArrowRight, Eye, Send, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { ActionForm } from '@/components/ui/action-form'
import { MessageBody } from '@/components/ui/message-body'
import type { ActionResult } from '@/lib/action-result'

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

export const ComposerCard = ({
  label,
  title,
  close,
  draft,
  action,
  complete,
  warning,
  review,
  audience,
  send,
  children,
}: ComposerCardProps) => {
  const { reviewing } = draft
  const disabled = !draft.text.trim() || !complete || draft.problem !== ''
  return (
    <section aria-label={label} className="min-w-0 rounded-2xl border bg-white p-4 shadow-[0_1px_4px_#101e440c] sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-semibold tracking-[-.02em]">{reviewing ? 'Controlla prima di inviare' : title}</h2>
        {close !== undefined && (
          <Link href={close} className="icon-btn" aria-label="Chiudi compositore">
            <X />
          </Link>
        )}
      </div>
      <ActionForm action={draft.sending(action)} className="flex flex-col gap-3.5">
        {warning}
        {reviewing ? (
          <div className="bg-sidebar space-y-3 rounded-xl p-4 text-[15px] leading-relaxed">
            <p className="text-sm font-semibold">{review?.to}</p>
            <MessageBody text={draft.text} />
            {review?.details}
          </div>
        ) : (
          children
        )}
        {draft.problem && (
          <p className="text-destructive flex items-center gap-2 text-sm" role="alert">
            {draft.problem}
            <button type="button" className="underline" onClick={draft.handleDismissProblem}>
              Chiudi
            </button>
          </p>
        )}
        <AttachedFiles draft={draft} />
        <div className="space-y-3 border-t pt-3">
          <p className="text-muted-foreground flex items-start gap-2 text-[13px] leading-relaxed">
            <audience.icon className="mt-0.5 size-4 shrink-0" />
            <span>{audience.text}</span>
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {reviewing ? (
              <button
                className="button"
                type="button"
                onClick={() => {
                  draft.review(false)
                }}
              >
                Modifica
              </button>
            ) : (
              draft.text && (
                <button
                  type="button"
                  className="text-muted-foreground mr-auto text-[13px] font-medium hover:underline"
                  onClick={draft.handleClear}
                >
                  Svuota
                </button>
              )
            )}
            {review && !reviewing ? (
              <button
                key="review"
                type="button"
                className="button primary min-h-10"
                disabled={disabled}
                onClick={() => {
                  draft.review(true)
                }}
              >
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
      </ActionForm>
    </section>
  )
}

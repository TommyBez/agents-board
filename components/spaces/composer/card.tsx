import { ArrowRight, Eye, Paperclip, Send, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { ActionForm } from '@/components/ui/action-form'
import { Button, ButtonLink } from '@/components/ui/button'
import { MessageBody } from '@/components/ui/message-body'
import type { ActionResult } from '@/lib/action-result'

import type { Message, SpaceDraft } from './draft'

interface ComposerCardProps {
  label: string
  title: string
  close?: string
  draft: SpaceDraft
  action: (message: Message) => Promise<ActionResult>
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
  const [reviewing, setReviewing] = useState(false)
  const handleReview = () => {
    setReviewing(!reviewing)
  }
  const disabled = !draft.text.trim() || !complete || draft.problem !== ''
  return (
    <section aria-label={label} className="min-w-0 rounded-2xl border bg-white p-4 shadow-[0_1px_4px_#101e440c] sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-semibold tracking-[-.02em]">{reviewing ? 'Controlla prima di inviare' : title}</h2>
        {close !== undefined && <ButtonLink icon={X} href={close} aria-label="Chiudi compositore" />}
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
            <Button className="underline" onClick={draft.handleDismissProblem}>
              Chiudi
            </Button>
          </p>
        )}
        {draft.files.length > 0 && (
          <ul className="space-y-1">
            {draft.files.map((file, index) => (
              <li className="flex items-center gap-2 text-sm" key={index}>
                <Paperclip size={14} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                {!reviewing && (
                  <Button
                    icon={X}
                    aria-label={`Rimuovi ${file.name}`}
                    onClick={() => {
                      draft.detach(index)
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="space-y-3 border-t pt-3">
          <p className="text-muted-foreground flex items-start gap-2 text-[13px] leading-relaxed">
            <audience.icon className="mt-0.5 size-4 shrink-0" />
            <span>{audience.text}</span>
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {reviewing ? (
              <Button label="Modifica" onClick={handleReview} />
            ) : (
              draft.text && (
                <Button className="text-muted-foreground mr-auto text-[13px] font-medium hover:underline" onClick={draft.handleClear}>
                  Svuota
                </Button>
              )
            )}
            {review && !reviewing ? (
              <button key="review" type="button" className="button primary min-h-10" disabled={disabled} onClick={handleReview}>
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

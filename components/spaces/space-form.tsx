'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import { ErrorNote } from '@/components/ui/error-note'
import { useAction, type ActionDone } from '@/components/ui/use-action'
import type { ActionResult } from '@/lib/action-result'
import { cn } from '@/lib/utils'
import { useRefreshHold } from './live-refresh'

interface SpaceFormProps {
  action: (form: FormData) => Promise<ActionResult>
  onDone?: ActionDone
  confirm?: string
  className?: string
  children: ReactNode
}

export function SpaceForm({ action, onDone, confirm, className, children }: SpaceFormProps) {
  const { pending, error, run, clear } = useAction()
  const [notice, setNotice] = useState<string>()
  const [asking, ask] = useState(false)
  const [approved, approve] = useState(false)
  useRefreshHold(pending)
  function settle() {
    ask(false)
    approve(false)
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (confirm && !asking) {
      ask(true)
      return
    }
    const form = new FormData(event.currentTarget)
    setNotice(undefined)
    run(
      () => action(form),
      (result) => {
        settle()
        setNotice(result.notice)
        onDone?.(result)
      },
    )
  }
  return (
    <form
      onSubmit={submit}
      className="min-w-0 space-y-2"
      aria-busy={pending}
      onChange={() => {
        clear()
        setNotice(undefined)
      }}
    >
      <fieldset disabled={pending} className={cn('min-w-0 disabled:opacity-70', className)}>
        {children}
        {asking && (
          <div className="basis-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <label className="flex items-start gap-2">
              <input className="mt-1 size-4 shrink-0" type="checkbox" required checked={approved} onChange={(e) => approve(e.target.checked)} />
              {confirm}
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="button small danger" disabled={!approved}>
                Conferma
              </button>
              <button type="button" className="button small" onClick={settle}>
                Indietro
              </button>
            </div>
          </div>
        )}
      </fieldset>
      {pending && (
        <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <LoaderCircle aria-hidden size={14} className="animate-spin" />
          Un momento…
        </span>
      )}
      {notice && !pending && (
        <p role="status" className="flex items-start gap-1.5 text-sm wrap-anywhere text-emerald-800">
          <Check aria-hidden className="mt-0.5 size-4 shrink-0" />
          {notice}
        </p>
      )}
      <ErrorNote error={error} />
    </form>
  )
}

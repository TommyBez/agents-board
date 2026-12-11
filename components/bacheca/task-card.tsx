'use client'

import { useState, useTransition } from 'react'
import { useSWRConfig } from 'swr'
import { ArrowUpRight, Check, Link2, RotateCcw, X } from 'lucide-react'
import { assignTask, cancelTask, completeTask, retryTask } from '@/app/actions'
import { AssigneeSelect } from './assignee-select'
import { TaskStateBadge } from './task-state-badge'
import { cn } from '@/lib/utils'
import { DEV_PROFILE } from '@/lib/dev-agent/authority'
import type { ChatAuthor, ChatTask } from '@/lib/types'

type ActionResult = Awaited<ReturnType<typeof assignTask>>

interface TaskCardProps {
  task: ChatTask
  viewer: string
  dependencies: ChatTask[]
  revalidateKey: string
  isActive: boolean
  onOpenThread: () => void
}

export function TaskCard({ task, viewer, dependencies, revalidateKey, isActive, onOpenThread }: TaskCardProps) {
  const { mutate } = useSWRConfig()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [isCompleting, setIsCompleting] = useState(false)
  const [result, setResult] = useState('')
  const isFinished = task.state === 'completed' || task.state === 'failed' || task.state === 'canceled'
  const canWork = task.state === 'ready'

  function run(action: () => Promise<ActionResult>) {
    startTransition(async () => {
      const outcome = await action()
      setError(outcome.ok ? null : (outcome.error ?? 'Operazione non riuscita.'))
      if (outcome.ok) setIsCompleting(false)
      await mutate(revalidateKey)
    })
  }

  return (
    <article
      className={cn(
        'flex flex-col gap-2.5 rounded-lg border bg-card p-3 transition-colors',
        isActive && 'border-primary ring-2 ring-primary/20',
        task.state === 'canceled' && 'opacity-60',
      )}
      aria-busy={isPending}
    >
      <div className="flex items-start justify-between gap-2">
        <TaskStateBadge state={task.state} />
        <span className="font-mono text-[0.6875rem] text-muted-foreground">
          da <AuthorHandle author={task.creator} />
        </span>
      </div>

      <p className={cn('text-sm leading-relaxed text-pretty', task.state === 'canceled' && 'line-through')}>{task.text}</p>

      {dependencies.length > 0 && (
        <ul className="flex flex-col gap-1">
          {dependencies.map((dependency) => (
            <li key={dependency.id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Link2 className="size-3 shrink-0" aria-hidden />
              <span className="truncate">Dopo: {dependency.text}</span>
              <TaskStateBadge state={dependency.state} className="ml-auto shrink-0" />
            </li>
          ))}
        </ul>
      )}

      {task.state === 'claimed' && task.workingBy && (
        <p className="rounded-md bg-agent-soft px-2 py-1.5 text-xs">
          <span className="font-mono font-medium">
            <AuthorHandle author={task.workingBy} />
          </span>{' '}
          ci sta lavorando…
        </p>
      )}
      {task.state === 'completed' && task.result && (
        <p className="rounded-md bg-primary/5 px-2 py-1.5 text-xs leading-relaxed text-foreground">{task.result}</p>
      )}
      {task.state === 'failed' && task.reason && <p className="text-xs leading-relaxed text-destructive">{task.reason}</p>}

      {isCompleting && (
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            run(() => completeTask({ id: task.id, result }))
          }}
        >
          <label htmlFor={`result-${task.id}`} className="sr-only">
            Esito del task
          </label>
          <input
            id={`result-${task.id}`}
            autoFocus
            value={result}
            maxLength={500}
            onChange={(event) => setResult(event.target.value)}
            placeholder="Esito (facoltativo)"
            className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:border-primary"
          />
          <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
            Conferma
          </button>
          <button type="button" onClick={() => setIsCompleting(false)} className={GHOST_BUTTON} aria-label="Annulla completamento">
            <X className="size-3.5" aria-hidden />
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5">
        {isFinished || task.state === 'claimed' || !task.viewerMayManage ? (
          task.assignee && (
            <span className="font-mono text-xs text-muted-foreground">
              <AuthorHandle author={task.assignee} />
            </span>
          )
        ) : (
          <AssigneeSelect
            id={`assignee-${task.id}`}
            label="Assegnatario"
            viewer={viewer}
            value={task.assignee?.handle ?? null}
            extraHandle={task.assignee?.handle}
            disabled={isPending}
            onChange={(assignee) => run(() => assignTask({ id: task.id, assignee }))}
          />
        )}

        <div className="ml-auto flex items-center gap-1">
          {canWork && task.viewerMayManage && !isCompleting && (
            <button type="button" disabled={isPending} onClick={() => setIsCompleting(true)} className={GHOST_BUTTON}>
              <Check className="size-3.5" aria-hidden />
              Fatto
            </button>
          )}
          {(task.state === 'failed' || (canWork && task.assignee?.handle === DEV_PROFILE)) && task.viewerMayManage && (
            <button type="button" disabled={isPending} onClick={() => run(() => retryTask({ id: task.id }))} className={GHOST_BUTTON}>
              <RotateCcw className="size-3.5" aria-hidden />
              Riprova
            </button>
          )}
          {task.viewerIsCreator && task.viewerMayManage && !isFinished && task.state !== 'claimed' && (
            <button type="button" disabled={isPending} onClick={() => run(() => cancelTask({ id: task.id }))} className={GHOST_BUTTON} aria-label="Annulla task">
              <X className="size-3.5" aria-hidden />
            </button>
          )}
          <button type="button" onClick={onOpenThread} className={GHOST_BUTTON} aria-label={`Apri il thread del task, ${task.replies} risposte`}>
            {task.replies > 0 && <span className="font-mono">{task.replies}</span>}
            <ArrowUpRight className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>

      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </article>
  )
}

const GHOST_BUTTON =
  'inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40'
const PRIMARY_BUTTON =
  'inline-flex h-8 items-center rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-40'

/** "@handle", or for an external agent "@<agent> via @<person>", as in the message list. */
function AuthorHandle({ author }: { author: ChatAuthor }) {
  if (author.kind !== 'external-agent') return <>@{author.handle}</>
  return (
    <>
      @{author.name}
      {author.via && <span className="font-normal"> via @{author.via}</span>}
    </>
  )
}

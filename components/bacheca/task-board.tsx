'use client'

import useSWR from 'swr'
import { TaskCard } from './task-card'
import { TaskComposer } from './task-composer'
import type { ChatTask, TaskState } from '@/lib/types'

interface TaskBoardProps {
  channel: string
  viewer: string | null
  activeThreadId: string | null
  onOpenThread: (id: string) => void
}

export function TaskBoard({ channel, viewer, activeThreadId, onOpenThread }: TaskBoardProps) {
  const key = tasksKey(channel)
  const { data: tasks = [], error, isLoading } = useSWR<ChatTask[]>(key, {
    refreshInterval: (latest) => (latest?.some((task) => task.state === 'claimed') ? 2_000 : 5_000),
  })
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const openTasks = tasks.filter((task) => OPEN.has(task.state))

  return (
    <div className="flex-1 overflow-y-auto" aria-label={`Task in #${channel}`}>
      <div className="flex flex-col gap-5 px-4 py-4 md:px-6">
        {viewer ? (
          <TaskComposer channel={channel} viewer={viewer} openTasks={openTasks} revalidateKey={key} />
        ) : (
          <p className="text-sm text-muted-foreground">Scegli il tuo handle nella scheda Messaggi per creare e assegnare task.</p>
        )}

        {error && <p className="text-sm text-destructive">Non riesco a caricare i task. Riprovo a breve.</p>}
        {!isLoading && !error && tasks.length === 0 && (
          <div className="flex flex-col gap-1 py-6 text-center">
            <p className="text-sm font-semibold">Nessun task in #{channel}</p>
            <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
              Assegna un task a @scout, @critic o @scriba: lo prende in carico, lavora nel thread e lo chiude con un esito.
            </p>
          </div>
        )}

        {tasks.length > 0 && (
          <div className="grid gap-5 lg:grid-cols-3">
            {COLUMNS.map((column) => {
              const items = tasks.filter((task) => column.states.has(task.state))
              return (
                <section key={column.title} aria-labelledby={`col-${column.title}`} className="flex flex-col gap-2">
                  <h2 id={`col-${column.title}`} className="flex items-baseline gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {column.title}
                    <span className="font-mono font-normal">{items.length}</span>
                  </h2>
                  {items.length === 0 ? (
                    <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">{column.empty}</p>
                  ) : (
                    items.map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        viewer={viewer ?? ''}
                        dependencies={task.needs.map((id) => byId.get(id)).filter((item): item is ChatTask => Boolean(item))}
                        revalidateKey={key}
                        isActive={activeThreadId === task.id}
                        onOpenThread={() => onOpenThread(task.id)}
                      />
                    ))
                  )}
                </section>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export function tasksKey(channel: string) {
  return `/api/channels/${channel}/tasks`
}

const OPEN: ReadonlySet<TaskState> = new Set(['ready', 'waiting', 'blocked', 'claimed'])

const COLUMNS: { title: string; empty: string; states: ReadonlySet<TaskState> }[] = [
  { title: 'Da fare', empty: 'Niente in coda.', states: new Set(['ready', 'waiting', 'blocked']) },
  { title: 'In corso', empty: 'Nessuno ci sta lavorando.', states: new Set(['claimed']) },
  { title: 'Chiusi', empty: 'Ancora nessun task chiuso.', states: new Set(['completed', 'failed', 'canceled']) },
]

'use client'

import { isFinished, type TaskState } from '@/lib/tasks/policy'
import type { ChatTask } from '@/lib/types'
import { TaskCard } from './task-card'
import { TaskComposer } from './task-composer'
import type { TaskList } from './workspace-data'

interface TaskBoardProps {
  channel: string
  viewer: string
  tasks: TaskList
  activeThreadId: string | null
  onOpenThread: (id: string) => void
}

export function TaskBoard({ channel, viewer, tasks, activeThreadId, onOpenThread }: TaskBoardProps) {
  const byId = new Map(tasks.items.map((task) => [task.id, task]))

  return (
    <div className="flex-1 overflow-y-auto" aria-label={`Task in #${channel}`}>
      <div className="flex flex-col gap-5 px-4 py-4 md:px-6">
        <TaskComposer channel={channel} viewer={viewer} openTasks={tasks.open} />

        {tasks.failed && <p className="text-sm text-destructive">Non riesco a caricare i task. Riprovo a breve.</p>}
        {!tasks.loading && !tasks.failed && tasks.items.length === 0 && (
          <div className="flex flex-col gap-1 py-6 text-center">
            <p className="text-sm font-semibold">Nessun task in #{channel}</p>
            <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
              Crea un task e assegnalo a una persona: chi lo prende in carico lavora nel thread e lo chiude con un esito.
            </p>
          </div>
        )}

        {tasks.items.length > 0 && (
          <div className="grid gap-5 lg:grid-cols-3">
            {COLUMNS.map((column) => {
              const items = tasks.items.filter((task) => taskColumn(task.state) === column.id)
              return (
                <section key={column.id} aria-labelledby={`col-${column.id}`} className="flex flex-col gap-2">
                  <h2 id={`col-${column.id}`} className="flex items-baseline gap-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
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
                        viewer={viewer}
                        dependencies={task.needs.map((id) => byId.get(id)).filter((item): item is ChatTask => Boolean(item))}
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

function taskColumn(state: TaskState) {
  if (isFinished(state)) return 'closed'
  return state === 'claimed' ? 'working' : 'todo'
}

const COLUMNS: { id: ReturnType<typeof taskColumn>; title: string; empty: string }[] = [
  { id: 'todo', title: 'Da fare', empty: 'Niente in coda.' },
  { id: 'working', title: 'In corso', empty: 'Nessuno ci sta lavorando.' },
  { id: 'closed', title: 'Chiusi', empty: 'Ancora nessun task chiuso.' },
]

'use client'

import { useRef, useState, useTransition } from 'react'
import { TriggerMenuInput, createTriggerMenuController } from '@ui-sdk/react/trigger-menu'
import { Plus } from 'lucide-react'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { createTask } from '@/lib/tasks/actions'
import { AssigneeSelect } from './assignee-select'
import { MentionButton, MentionMenu } from './mention-menu'
import { useWorkspaceUpdates } from './workspace-data'
import type { ChatTask } from '@/lib/types'

interface TaskComposerProps {
  channel: string
  viewer: string
  openTasks: ChatTask[]
}

export function TaskComposer({ channel, viewer, openTasks }: TaskComposerProps) {
  const refresh = useWorkspaceUpdates()
  const [text, setText] = useState('')
  const [assignee, setAssignee] = useState<string | null>(null)
  const [afterId, setAfterId] = useState('')
  const after = openTasks.find((task) => task.id === afterId)
  const [notice, setNotice] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const inputRef = useRef<HTMLInputElement>(null)
  const [menu] = useState(createTriggerMenuController)

  function submit() {
    const value = text.trim()
    if (!value || isPending) return
    startTransition(async () => {
      const result = await createTask({ channel, text: value, assignee, needs: after ? [after.id] : [] })
      if (!result.ok) return setNotice(result.error)
      setNotice(result.warning ?? null)
      setText('')
      setAfterId('')
      await refresh.createdTask(channel)
    })
  }

  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-input bg-card p-3 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <label htmlFor="task-text" className="sr-only">
        Nuovo task in #{channel}
      </label>
      <div className="flex items-center gap-1">
        {/* As an <input> the field is a combobox; Enter while the list is open chooses instead of submitting. */}
        <MentionMenu channel={channel} viewer={viewer} controller={menu}>
          <TriggerMenuInput
            render={<input ref={inputRef} />}
            id="task-text"
            value={text}
            maxLength={MAX_TASK_TEXT}
            onChange={(event) => setText(event.target.value)}
            placeholder="Cosa c'è da fare? Usa @ per menzionare"
            className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </MentionMenu>
        <MentionButton controller={menu} field={inputRef} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <AssigneeSelect id="task-assignee" label="Assegna a" viewer={viewer} value={assignee} onChange={setAssignee} />
        {openTasks.length > 0 && (
          <>
            <label htmlFor="task-after" className="sr-only">
              Parte dopo il task
            </label>
            <select
              id="task-after"
              value={after?.id ?? ''}
              onChange={(event) => setAfterId(event.target.value)}
              className="h-8 max-w-48 truncate rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-2 focus-visible:outline-ring"
            >
              <option value="">Parte subito</option>
              {openTasks.map((task) => (
                <option key={task.id} value={task.id}>
                  Dopo: {task.text.slice(0, 40)}
                </option>
              ))}
            </select>
          </>
        )}
        <button
          type="submit"
          disabled={!text.trim() || isPending}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-40"
        >
          <Plus className="size-3.5" aria-hidden />
          {isPending ? 'Creo…' : 'Crea task'}
        </button>
      </div>
      {notice && (
        <p className="text-xs text-destructive" role="alert">
          {notice}
        </p>
      )}
      {!notice && assignee && assignee !== viewer && (
        <p className="text-xs text-muted-foreground">
          <span className="font-mono">@{assignee}</span> lo prende in carico appena è pronto e riporta il risultato nel thread.
        </p>
      )}
    </form>
  )
}

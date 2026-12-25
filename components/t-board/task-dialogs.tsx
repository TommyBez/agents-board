import { useState } from 'react'
import type { ComponentProps } from 'react'

import { FormDialog } from '@/components/ui/dialog'
import type { FormDialogProps } from '@/components/ui/dialog'
import { TextArea } from '@/components/ui/text-area'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import type { ChatMessage } from '@/lib/messages/queries'
import { snippet } from '@/lib/messages/snippet'
import { assignTask, cancelTask, convertToTask, setTaskNeeds, taskWork, updateTaskFields } from '@/lib/tasks/actions'
import type { ChatTask } from '@/lib/types'

import { AssigneeSelect } from './assignee-select'
import { ChannelTasks, FieldInputs, NeedsInput } from './task-fields'
import type { TaskList } from './task-fields'
import { useViewer } from './workspace-data'

interface TaskDialogProps {
  task: ChatTask
  tasks: TaskList
}

interface TaskFormProps extends Omit<FormDialogProps, 'title' | 'submit' | 'cancel'> {
  task: ChatTask
  edit: TaskEdit
  submit?: string
}

const TaskForm = ({ task, edit, children, ...form }: TaskFormProps) => {
  const { title } = TASK_EDITS[edit]
  return (
    <FormDialog submit={title} {...form} title={title} cancel="Indietro">
      <p className="line-clamp-3 text-sm font-medium wrap-anywhere">{snippet(task.text)}</p>
      {children}
    </FormDialog>
  )
}

interface NoteProps extends Omit<ComponentProps<typeof TextArea>, 'onChange'> {
  onChange: (value: string) => void
}

const Note = ({ onChange, ...field }: NoteProps) => (
  <TextArea
    {...field}
    className="field min-h-24 resize-y"
    data-autofocus
    maxLength={MAX_TASK_RESULT}
    onChange={(event) => {
      onChange(event.target.value)
    }}
  />
)

const AssignDialog = ({ task }: TaskDialogProps) => {
  const current = task.assignee?.handle ?? null
  const [assignee, setAssignee] = useState(current)
  return (
    <TaskForm task={task} edit="assign" submit="Salva" action={async () => await assignTask({ id: task.id, assignee, expected: current })}>
      <AssigneeSelect channel={task.channel} value={assignee} onChange={setAssignee} allowDev={task.can.handToDev} />
    </TaskForm>
  )
}

const FieldsDialog = ({ task, tasks }: TaskDialogProps) => {
  const [list, setList] = useState(tasks)
  const current = { project: task.project, priority: task.priority, due: task.due }
  const [fields, setFields] = useState(current)
  return (
    <TaskForm
      task={task}
      edit="fields"
      submit="Salva"
      action={async () => await updateTaskFields({ id: task.id, fields, expected: current })}
    >
      <ChannelTasks list={list} onChange={setList}>
        {(items) => (
          <FieldInputs
            fields={fields}
            onChange={(patch) => {
              setFields({ ...fields, ...patch })
            }}
            tasks={items}
          />
        )}
      </ChannelTasks>
    </TaskForm>
  )
}

const NeedsDialog = ({ task, tasks }: TaskDialogProps) => {
  const [list, setList] = useState(tasks)
  const [needs, setNeeds] = useState(task.needs)
  return (
    <TaskForm task={task} edit="needs" submit="Salva" action={async () => await setTaskNeeds({ id: task.id, needs })}>
      <ChannelTasks list={list} onChange={setList}>
        {(items, loaded) => {
          const choices = items.filter((item) => item.id !== task.id && item.state !== 'canceled')
          return (
            <>
              <NeedsInput choices={choices} value={needs} onChange={setNeeds} />
              {loaded && !choices.length && !needs.length && <p className="subtle">Non ci sono altri task disponibili in questo canale.</p>}
            </>
          )
        }}
      </ChannelTasks>
    </TaskForm>
  )
}

const BlockDialog = ({ task }: TaskDialogProps) => {
  const viewer = useViewer()
  const [text, setText] = useState('')
  const [askOwner, setAskOwner] = useState(false)
  const owner = task.creator.via ?? task.creator.handle
  return (
    <TaskForm
      task={task}
      edit="block"
      disabled={!text.trim()}
      action={async () => await taskWork({ id: task.id, epoch: task.epoch, action: 'block', text, askOwner })}
    >
      <Note label="Cosa serve per procedere?" required value={text} onChange={setText} />
      {owner !== viewer.handle && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-primary size-4"
            checked={askOwner}
            onChange={(event) => {
              setAskOwner(event.target.checked)
            }}
          />
          <span className="min-w-0 wrap-anywhere">Avvisa @{owner} nella conversazione</span>
        </label>
      )}
    </TaskForm>
  )
}

const CompleteDialog = ({ task }: TaskDialogProps) => {
  const [text, setText] = useState('')
  return (
    <TaskForm task={task} edit="complete" action={async () => await taskWork({ id: task.id, epoch: task.epoch, action: 'complete', text })}>
      <Note label="Risultato del lavoro" placeholder="Risultato o link…" value={text} onChange={setText} />
    </TaskForm>
  )
}

const CancelDialog = ({ task }: TaskDialogProps) => (
  <TaskForm task={task} edit="cancel" danger action={async () => await cancelTask({ id: task.id })}>
    <p className="subtle">Il lavoro si interromperà. I task dipendenti resteranno in attesa.</p>
  </TaskForm>
)

const AnswerDialog = ({ task }: TaskDialogProps) => {
  const [answer, setAnswer] = useState({ text: '', clientId: '' })
  const question = task.blocked?.reason ?? ''
  return (
    <TaskForm
      task={task}
      edit="answer"
      disabled={!answer.text.trim()}
      action={async () => await taskWork({ id: task.id, epoch: task.epoch, action: 'answer', question, ...answer })}
    >
      <p className="bg-agent-soft rounded-lg p-3 text-sm wrap-anywhere">{question}</p>
      <Note
        label="Risposta nella conversazione"
        hint="Solo su T-Board"
        required
        value={answer.text}
        onChange={(text) => {
          setAnswer({ text, clientId: crypto.randomUUID() })
        }}
      />
    </TaskForm>
  )
}

export const TASK_EDITS = {
  assign: { title: 'Assegna task', Dialog: AssignDialog },
  fields: { title: 'Modifica dettagli', Dialog: FieldsDialog },
  needs: { title: 'Modifica dipendenze', Dialog: NeedsDialog },
  block: { title: 'Blocca task', Dialog: BlockDialog },
  complete: { title: 'Completa task', Dialog: CompleteDialog },
  cancel: { title: 'Annulla task', Dialog: CancelDialog },
  answer: { title: 'Rispondi e sblocca', Dialog: AnswerDialog },
}

export type TaskEdit = keyof typeof TASK_EDITS

export const ConvertToTaskDialog = ({ message, onSuccess }: { message: ChatMessage; onSuccess?: () => void }) => {
  const [assignee, setAssignee] = useState<string | null>(null)
  return (
    <FormDialog
      title="Trasforma in task"
      submit="Crea task"
      action={async () => await convertToTask({ id: message.id, assignee })}
      onSuccess={onSuccess}
    >
      <p className="bg-muted line-clamp-5 rounded-xl p-3 text-sm wrap-anywhere">{snippet(message.text)}</p>
      <AssigneeSelect channel={message.channel} value={assignee} onChange={setAssignee} allowDev={message.viewerMayHandToDev} />
    </FormDialog>
  )
}

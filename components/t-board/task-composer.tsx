'use client'

import { Textarea } from '@ui-sdk/react/textarea'
import { toast } from '@ui-sdk/react/toast'
import { TriggerMenuInput, createTriggerMenuController } from '@ui-sdk/react/trigger-menu'
import { ArrowDown, GitBranch, Plus, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useMemo, useRef, useState } from 'react'
import type { ComponentProps, SubmitEvent } from 'react'

import { useSubmission } from '@/components/ui/action-form'
import { Button } from '@/components/ui/button'
import { Modal, useDialogState, useOpenDialog } from '@/components/ui/dialog'
import { draftsFor } from '@/components/ui/drafts'
import { ErrorNote } from '@/components/ui/error-note'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { channelTasksPath, threadIn } from '@/lib/channels/routes'
import { snippet } from '@/lib/messages/snippet'
import { planTasks } from '@/lib/tasks/actions'
import { DEFAULT_FIELDS } from '@/lib/tasks/labels'
import { MAX_ATOMIC_PLAN as MAX_PLAN, MAX_NEEDS } from '@/lib/tasks/limits'
import { withoutStep } from '@/lib/tasks/plan-step'
import type { PlanStep } from '@/lib/tasks/plan-step'
import type { TasksPage } from '@/lib/tasks/queries'
import { cn } from '@/lib/utils'

import { AssigneeSelect } from './assignee-select'
import { ChannelSelect } from './channel-select'
import { MentionButton, MentionMenu } from './mention-menu'
import { closeNavigation } from './sidebar-nav'
import { ChannelTasks, FieldInputs, NeedsInput, taskList } from './task-fields'
import { useView } from './thread-link'
import { useChannel } from './workspace-data'

interface PlanDraft {
  seed: ChannelSeed
  channel: string
  steps: PlanStep[]
  active: number
  clientId?: string
}

const drafts = draftsFor<PlanDraft>(() => false)

export interface TaskSeed {
  channel?: string
  project?: string
  assignee?: string
}

interface ChannelSeed extends TaskSeed {
  channel: string
}

const draftKey = ({ channel, project, assignee }: ChannelSeed) => JSON.stringify([channel, project, assignee])

const draftFrom = (seed: ChannelSeed): PlanDraft =>
  drafts.read(draftKey(seed)) ?? {
    seed,
    channel: seed.channel,
    active: 0,
    steps: [{ ...DEFAULT_FIELDS, key: 's1', text: '', needs: [], project: seed.project ?? '', assignee: seed.assignee ?? null }],
  }

export const useTaskComposer = (here = false) => {
  const [element, open] = useOpenDialog()
  const compose = (seed: TaskSeed = {}, tasks?: TasksPage) => {
    open(<TaskComposerDialog seed={seed} tasks={tasks} here={here} onReopen={compose} />)
  }
  return [element, compose] as const
}

interface NewTaskButtonProps extends ComponentProps<'button'> {
  seed?: TaskSeed | Promise<TaskSeed>
  tasks?: TasksPage
}

export const NewTaskButton = ({ seed, tasks, ...button }: NewTaskButtonProps) => {
  const [composer, compose] = useTaskComposer(true)
  const open = async () => {
    compose(await seed, tasks)
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        {...button}
        onClick={() => {
          void open()
        }}
      />
      {composer}
    </>
  )
}

interface TaskComposerDialogProps {
  seed: TaskSeed
  tasks?: TasksPage
  here: boolean
  onReopen: (seed: TaskSeed) => void
}

const stepOwner = ({ assignee, needs }: PlanStep) => {
  if (assignee !== null) {
    return `@${assignee}`
  }
  return needs.length ? 'Dopo le dipendenze' : 'Indipendente'
}

const differsFromSeed = ({ seed, channel, steps, active }: PlanDraft) => {
  const step = steps[active]
  return (
    steps.length > 1 ||
    !!step.text.trim() ||
    !!step.needs.length ||
    !!step.due ||
    step.priority !== 'normal' ||
    channel !== seed.channel ||
    step.assignee !== (seed.assignee ?? null) ||
    step.project !== (seed.project ?? '')
  )
}

const TaskComposerDialog = ({ seed: { channel: chosen, ...rest }, tasks, here, onReopen }: TaskComposerDialogProps) => {
  const router = useRouter()
  const view = useView()
  const current = useChannel()
  const { handleClose } = useDialogState()
  const [draft, setDraft] = useState(() => draftFrom({ ...rest, channel: chosen ?? current }))
  const { seed, channel, steps, active } = draft
  const key = draftKey(seed)
  const [list, setList] = useState(() => taskList(channel, channel === seed.channel ? tasks : undefined))
  const step = steps[active]
  const multi = steps.length > 1
  const hasDraft = differsFromSeed(draft)
  const tooMany = steps.findIndex((item) => item.needs.length > MAX_NEEDS)

  const keep = (next: PlanDraft) => {
    drafts.save(key, next)
    setDraft(next)
  }
  const { form, pending, error, dismiss } = useSubmission(
    async () => {
      const clientId = draft.clientId ?? crypto.randomUUID()
      keep({ ...draft, clientId })
      const result = await planTasks({ channel, clientId, steps })
      if (result.ok && drafts.read(key)?.clientId === clientId) {
        drafts.remove(key)
      }
      return result
    },
    (result) => {
      handleClose()
      closeNavigation()
      if (result.id !== undefined) {
        router.push(threadIn(here ? view : channelTasksPath(channel), result.id), { scroll: false })
      }
    }
  )
  const update = (patch: Partial<PlanDraft>) => {
    dismiss()
    keep({ ...draft, ...(patch.steps ? { clientId: undefined } : {}), ...patch })
  }
  const change = (patch: Partial<PlanStep>) => {
    update({ steps: steps.map((item, index) => (index === active ? { ...item, ...patch } : item)) })
  }
  const add = () => {
    const last = steps.at(-1)
    if (!last) {
      return
    }
    const nextKey = `s${Number(last.key.slice(1)) + 1}`
    update({
      steps: [...steps, { ...DEFAULT_FIELDS, key: nextKey, text: '', assignee: null, project: last.project, needs: [last.key] }],
      active: steps.length,
    })
  }
  const remove = () => {
    update({ steps: withoutStep(steps, step), active: Math.max(0, active - 1) })
  }
  const discard = () => {
    drafts.remove(key)
    handleClose()
    if (hasDraft) {
      toast('Bozza eliminata', {
        action: {
          label: 'Annulla',
          onAction: () => {
            if (drafts.read(key)) {
              return
            }
            drafts.save(key, draft)
            onReopen(seed)
          },
        },
      })
    }
  }
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    const empty = steps.findIndex((item) => !item.text.trim())
    if (empty === -1 && tooMany === -1) {
      return
    }
    event.preventDefault()
    update({ active: empty === -1 ? tooMany : empty })
  }
  const submitLabel = multi ? `Crea ${steps.length} task` : 'Crea task'
  const earlier = steps
    .slice(0, active)
    .map((item, index) => ({ id: item.key, text: `Passaggio ${index + 1} · ${item.text || 'Senza titolo'}` }))
  return (
    <Modal title={multi ? 'Nuovo piano' : 'Nuovo task'} busy={pending} className={multi ? 'max-w-[810px]' : 'max-w-[580px]'}>
      <form className="flex min-h-0 flex-1 flex-col" {...form} onSubmit={submit}>
        <div className="scroll-pane">
          <fieldset disabled={pending} className="min-w-0 space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <ChannelSelect
                label="Canale"
                value={channel}
                compact
                className="min-w-0 flex-1 sm:max-w-[245px]"
                onChange={(next) => {
                  setList(taskList(next))
                  update({
                    channel: next,
                    steps: steps.map((item) => ({
                      ...item,
                      assignee: null,
                      needs: item.needs.filter((id) => steps.some((s) => s.key === id)),
                    })),
                  })
                }}
              />
              <button
                type="button"
                className="button small max-sm:min-h-[42px]"
                onClick={add}
                disabled={steps.length >= MAX_PLAN}
                aria-label="Aggiungi passaggio"
              >
                <Plus />
                <span className="sm:hidden">Passaggio</span>
                <span className="hidden sm:inline">Aggiungi passaggio</span>
              </button>
            </div>
            <div className={cn(multi && 'grid items-start gap-5 md:grid-cols-[200px_1fr]')}>
              {multi && (
                <PlanSteps
                  steps={steps}
                  active={active}
                  onSelect={(index) => {
                    update({ active: index })
                  }}
                />
              )}
              <div className="min-w-0 space-y-4" key={step.key}>
                <StepText
                  channel={channel}
                  value={step.text}
                  onChange={(text) => {
                    change({ text })
                  }}
                  index={multi ? active + 1 : 0}
                />
                <ChannelTasks list={list} onChange={setList} label="Altri task del canale">
                  {(items) => (
                    <>
                      <div className="grid gap-3.5 min-[460px]:grid-cols-2">
                        <AssigneeSelect
                          channel={channel}
                          value={step.assignee}
                          onChange={(assignee) => {
                            change({ assignee })
                          }}
                        />
                        <FieldInputs fields={step} onChange={change} tasks={items} />
                      </div>
                      <NeedsInput
                        choices={[...earlier, ...items.filter((item) => item.state !== 'canceled')]}
                        value={step.needs}
                        onChange={(needs) => {
                          change({ needs })
                        }}
                      />
                    </>
                  )}
                </ChannelTasks>
                {multi && (
                  <div className="flex justify-end">
                    <button type="button" className="filter-btn text-destructive" onClick={remove}>
                      <Trash2 />
                      Rimuovi passaggio
                    </button>
                  </div>
                )}
              </div>
            </div>
          </fieldset>
        </div>
        <div className="shrink-0 space-y-3 border-t bg-white px-5 py-4">
          <ErrorNote error={tooMany === -1 ? error : `Passaggio ${tooMany + 1} · massimo ${MAX_NEEDS} dipendenze.`} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button label={hasDraft ? 'Elimina bozza' : 'Annulla'} disabled={pending} onClick={discard} />
            <Button
              label={pending ? 'Creazione…' : submitLabel}
              type="submit"
              className="primary"
              disabled={pending || tooMany !== -1 || steps.some((item) => !item.text.trim())}
            />
          </div>
        </div>
      </form>
    </Modal>
  )
}

interface PlanStepsProps {
  steps: PlanStep[]
  active: number
  onSelect: (index: number) => void
}

const PlanSteps = ({ steps, active, onSelect }: PlanStepsProps) => (
  <div className="flex max-w-full gap-1 overflow-x-auto md:flex-col">
    {steps.map((item, index) => (
      <button
        key={item.key}
        type="button"
        className={cn(
          'flex min-h-11 w-40 shrink-0 items-center gap-2 rounded-lg border p-2 text-left text-[13px] md:w-full',
          active === index ? 'border-primary/25 bg-accent text-primary' : 'hover:bg-muted border-transparent'
        )}
        onClick={() => {
          onSelect(index)
        }}
        aria-pressed={active === index}
      >
        <span className="grid size-5 shrink-0 place-items-center rounded-md border bg-white font-mono text-[11px]">{index + 1}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{snippet(item.text) || 'Senza titolo'}</span>
          <span className="text-muted-foreground flex items-center gap-1 truncate text-xs">
            {item.needs.length ? <ArrowDown className="size-3 shrink-0" /> : <GitBranch className="size-3 shrink-0" />}
            <span className="truncate">{stepOwner(item)}</span>
          </span>
        </span>
      </button>
    ))}
  </div>
)

const StepText = ({
  channel,
  value,
  onChange,
  index,
}: {
  channel: string
  value: string
  onChange: (value: string) => void
  index: number
}) => {
  const menu = useMemo(() => createTriggerMenuController(), [])
  const inputRef = useRef<HTMLTextAreaElement>(null)
  return (
    <div className="label">
      <label htmlFor="step-text">{index ? `Passaggio ${index}` : 'Cosa c’è da fare?'}</label>
      <div className="relative">
        <MentionMenu channel={channel} controller={menu}>
          <TriggerMenuInput
            render={<Textarea />}
            ref={inputRef}
            id="step-text"
            value={value}
            data-autofocus
            rows={3}
            maxLength={MAX_TASK_TEXT}
            onChange={(e) => {
              onChange(e.target.value)
            }}
            placeholder="Risultato atteso…"
            className="field max-h-56 min-h-24 resize-y pt-2.5 pr-10 text-[15px]"
          />
        </MentionMenu>
        <div className="absolute right-2 bottom-2">
          <MentionButton controller={menu} field={inputRef} />
        </div>
      </div>
    </div>
  )
}

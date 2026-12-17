'use client'

import { useRef, useState } from 'react'
import { toast } from '@ui-sdk/react/toast'
import { Textarea } from '@ui-sdk/react/textarea'
import { TriggerMenuInput, createTriggerMenuController } from '@ui-sdk/react/trigger-menu'
import { ArrowDown, GitBranch, Plus, Trash2 } from 'lucide-react'
import { Modal } from '@/components/ui/dialog'
import { draftStore } from '@/components/ui/draft-store'
import { ErrorNote } from '@/components/ui/error-note'
import { useAction } from '@/components/ui/use-action'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { snippet } from '@/lib/messages/snippet'
import { DEFAULT_FIELDS } from '@/lib/tasks/labels'
import { MAX_ATOMIC_PLAN as MAX_PLAN, MAX_NEEDS } from '@/lib/tasks/limits'
import { withoutStep, type PlanStep } from '@/lib/tasks/plan-step'
import { cn } from '@/lib/utils'
import { AssigneeSelect } from './assignee-select'
import { ChannelSelect } from './channel-select'
import { useEnvironment } from './environment'
import { MentionButton, MentionMenu } from './mention-menu'
import { useMutations } from './mutations'
import { useRoute } from './navigation'
import { useOverlays, type TaskSeed } from './overlays'
import { FieldInputs, NeedsInput } from './task-fields'
import { More } from './ui'
import { useDirectory, useTasks } from './workspace-data'

interface PlanDraft {
  channel: string
  steps: PlanStep[]
  active: number
  clientId?: string
}

const drafts = draftStore<PlanDraft>(() => false)

export function TaskComposer({ seed, onClose }: { seed: TaskSeed; onClose: () => void }) {
  const { viewer } = useEnvironment()
  const route = useRoute()
  const { create } = useOverlays()
  const { channels } = useDirectory()
  const initialChannel = seed.channel || route.channel
  const draftKey = JSON.stringify([viewer, initialChannel, seed.project, seed.assignee])
  const [draft, setDraft] = useState<PlanDraft>(() => {
    const saved = drafts.read(draftKey)
    if (saved && (!channels || channels.some(({ path }) => path === saved.channel))) return saved
    return {
      channel: initialChannel,
      active: 0,
      steps: [{ ...DEFAULT_FIELDS, key: 's1', text: '', needs: [], project: seed.project ?? '', assignee: seed.assignee ?? null }],
    }
  })
  const { channel, steps, active } = draft
  const step = steps[active]
  const multi = steps.length > 1
  const hasDraft =
    multi ||
    !!step.text.trim() ||
    !!step.needs.length ||
    !!step.due ||
    step.priority !== 'normal' ||
    channel !== initialChannel ||
    step.assignee !== (seed.assignee ?? null) ||
    step.project !== (seed.project ?? '')
  const tooMany = steps.findIndex((item) => item.needs.length > MAX_NEEDS)
  const { planTasks } = useMutations()
  const list = useTasks(channel)
  const { run, pending, error, clear } = useAction()

  function update(patch: Partial<PlanDraft>) {
    const next = { ...draft, ...(patch.steps ? { clientId: undefined } : {}), ...patch }
    clear()
    drafts.save(draftKey, next)
    setDraft(next)
  }
  function change(patch: Partial<PlanStep>) {
    update({ steps: steps.map((item, index) => (index === active ? { ...item, ...patch } : item)) })
  }
  function add() {
    const last = steps[steps.length - 1]
    const key = 's' + (Number(last.key.slice(1)) + 1)
    update({
      steps: [...steps, { ...DEFAULT_FIELDS, key, text: '', assignee: null, project: last.project, needs: [last.key] }],
      active: steps.length,
    })
  }
  function remove() {
    update({ steps: withoutStep(steps, step), active: Math.max(0, active - 1) })
  }
  function discard() {
    drafts.remove(draftKey)
    onClose()
    if (hasDraft)
      toast('Bozza eliminata', {
        action: {
          label: 'Annulla',
          onAction: () => {
            if (drafts.read(draftKey)) return
            drafts.save(draftKey, draft)
            create({ ...seed, channel: initialChannel })
          },
        },
      })
  }
  function submit() {
    const empty = steps.findIndex((item) => !item.text.trim())
    if (empty >= 0 || tooMany >= 0) {
      update({ active: empty >= 0 ? empty : tooMany })
      return
    }
    const clientId = draft.clientId ?? crypto.randomUUID()
    update({ clientId })
    run(
      () => planTasks({ channel, clientId, steps }),
      (result) => {
        if (drafts.read(draftKey)?.clientId === clientId) drafts.remove(draftKey)
        onClose()
        if (result.id) route.openThread(result.id)
      },
    )
  }
  const choices = [
    ...steps.slice(0, active).map((item, index) => ({ id: item.key, text: `Passaggio ${index + 1} · ${item.text || 'Senza titolo'}` })),
    ...list.items.filter((item) => item.state !== 'canceled'),
  ]
  return (
    <Modal
      title={multi ? 'Nuovo piano' : 'Nuovo task'}
      onClose={onClose}
      busy={pending}
      className={multi ? 'max-w-[810px]' : 'max-w-[580px]'}
    >
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="scroll-pane">
          <fieldset disabled={pending} className="min-w-0 space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <ChannelSelect
                label="Canale"
                value={channel}
                compact
                className="min-w-0 flex-1 sm:max-w-[245px]"
                onChange={(next) => {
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
                <div className="flex max-w-full gap-1 overflow-x-auto md:flex-col">
                  {steps.map((item, index) => (
                    <button
                      key={item.key}
                      type="button"
                      className={cn(
                        'flex min-h-11 w-40 shrink-0 items-center gap-2 rounded-lg border p-2 text-left text-[13px] md:w-full',
                        active === index ? 'border-primary/25 bg-accent text-primary' : 'border-transparent hover:bg-muted',
                      )}
                      onClick={() => update({ active: index })}
                      aria-pressed={active === index}
                    >
                      <span className="grid size-5 shrink-0 place-items-center rounded-md border bg-white font-mono text-[11px]">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{snippet(item.text) || 'Senza titolo'}</span>
                        <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                          {item.needs.length ? <ArrowDown className="size-3 shrink-0" /> : <GitBranch className="size-3 shrink-0" />}
                          <span className="truncate">
                            {item.assignee ? '@' + item.assignee : item.needs.length ? 'Dopo le dipendenze' : 'Indipendente'}
                          </span>
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <div className="min-w-0 space-y-4" key={step.key}>
                <StepText channel={channel} value={step.text} onChange={(text) => change({ text })} index={multi ? active + 1 : 0} />
                <div className="grid gap-3.5 min-[460px]:grid-cols-2">
                  <AssigneeSelect channel={channel} value={step.assignee} onChange={(assignee) => change({ assignee })} />
                  <FieldInputs fields={step} onChange={change} tasks={list.items} />
                </div>
                <NeedsInput choices={choices} value={step.needs} onChange={(needs) => change({ needs })} />
                <More list={list} label="Altri task del canale" />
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
          <ErrorNote
            error={
              list.denied ? 'Canale non disponibile.' : tooMany >= 0 ? `Passaggio ${tooMany + 1} · massimo ${MAX_NEEDS} dipendenze.` : error
            }
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" className="button" disabled={pending} onClick={discard}>
              {hasDraft ? 'Elimina bozza' : 'Annulla'}
            </button>
            <button
              type="submit"
              className="button primary"
              disabled={pending || list.denied || tooMany >= 0 || steps.some((item) => !item.text.trim())}
            >
              {pending ? 'Creazione…' : multi ? `Crea ${steps.length} task` : 'Crea task'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}

function StepText({
  channel,
  value,
  onChange,
  index,
}: {
  channel: string
  value: string
  onChange: (value: string) => void
  index: number
}) {
  const [menu] = useState(createTriggerMenuController)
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
            autoFocus
            rows={3}
            maxLength={MAX_TASK_TEXT}
            onChange={(e) => onChange(e.target.value)}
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

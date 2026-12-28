import { Check, Clock, Pencil, Play, RotateCw } from 'lucide-react'

import { RETRY_WITH_DEV } from '@/lib/tasks/state'
import { ANSWER_TEXT } from '@/lib/tasks/stops'
import type { ChatTask } from '@/lib/types'

import type { TaskEdit } from './task-dialogs'

export type ClaimChange = 'claim' | 'renew' | 'release' | 'unblock'

interface TaskActionsProps {
  task: ChatTask
  pending: boolean
  onEdit: (edit: TaskEdit) => void
  onAnswer: (question: string) => void
  onChange: (action: ClaimChange) => void
  onRetry: () => void
}

export const TaskActions = ({ task: { can, blocked, stop }, pending, onEdit, onAnswer, onChange, onRetry }: TaskActionsProps) => (
  <div className="flex flex-wrap gap-2 empty:hidden">
    {can.claim && (
      <button
        type="button"
        className="button small primary"
        disabled={pending}
        onClick={() => {
          onChange('claim')
        }}
      >
        <Play />
        Prendi in carico
      </button>
    )}
    {can.complete && (
      <button
        type="button"
        className={can.held ? 'button small primary' : 'button small'}
        disabled={pending}
        onClick={() => {
          onEdit('complete')
        }}
      >
        <Check />
        Completa
      </button>
    )}
    {can.held && (
      <button
        type="button"
        className="button small"
        onClick={() => {
          onChange('renew')
        }}
        disabled={pending}
      >
        <Clock />
        Rinnova
      </button>
    )}
    {can.unblock && (
      <>
        {blocked && stop?.kind === 'question' && (
          <button
            type="button"
            className="button small primary"
            onClick={() => {
              onAnswer(blocked.reason)
            }}
            disabled={pending}
          >
            {ANSWER_TEXT.title}
          </button>
        )}
        <button
          type="button"
          className="button small"
          onClick={() => {
            onChange('unblock')
          }}
          disabled={pending}
        >
          Sblocca
        </button>
      </>
    )}
    {(can.reopen || can.redispatch) && (
      <button type="button" className="button small" disabled={pending} onClick={onRetry}>
        <RotateCw />
        {can.redispatch ? RETRY_WITH_DEV : 'Riapri'}
      </button>
    )}
    {can.edit && (
      <button
        type="button"
        className="button small"
        onClick={() => {
          onEdit('fields')
        }}
      >
        <Pencil />
        Modifica
      </button>
    )}
  </div>
)

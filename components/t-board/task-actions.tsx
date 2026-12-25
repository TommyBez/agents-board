import { Check, Clock, Flag, Play, RotateCw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { RETRY_WITH_DEV } from '@/lib/tasks/state'
import type { ChatTask } from '@/lib/types'

import { TASK_EDITS } from './task-dialogs'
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

export const TaskActions = ({ task: { can, blocked }, pending, onEdit, onAnswer, onChange, onRetry }: TaskActionsProps) => (
  <div className="flex flex-wrap gap-2 empty:hidden">
    {can.claim && (
      <Button
        icon={Play}
        label="Prendi in carico"
        className="small primary"
        disabled={pending}
        onClick={() => {
          onChange('claim')
        }}
      />
    )}
    {can.complete && (
      <Button
        icon={Check}
        label="Completa"
        className={can.held ? 'small primary' : 'small'}
        disabled={pending}
        onClick={() => {
          onEdit('complete')
        }}
      />
    )}
    {can.held && (
      <Button
        icon={Clock}
        label="Rinnova"
        className="small"
        onClick={() => {
          onChange('renew')
        }}
        disabled={pending}
      />
    )}
    {can.unblock && (
      <>
        {blocked && (
          <Button
            label={TASK_EDITS.answer.title}
            className="small primary"
            onClick={() => {
              onAnswer(blocked.reason)
            }}
            disabled={pending}
          />
        )}
        <Button
          label="Sblocca"
          className="small"
          onClick={() => {
            onChange('unblock')
          }}
          disabled={pending}
        />
      </>
    )}
    {(can.reopen || can.redispatch) && (
      <Button icon={RotateCw} label={can.redispatch ? RETRY_WITH_DEV : 'Riapri'} className="small" disabled={pending} onClick={onRetry} />
    )}
    {can.edit && (
      <Button
        icon={Flag}
        label="Dettagli"
        className="small"
        onClick={() => {
          onEdit('fields')
        }}
      />
    )}
  </div>
)

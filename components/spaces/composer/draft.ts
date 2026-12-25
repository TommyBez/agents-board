import { useState } from 'react'
import type { ChangeEvent } from 'react'

import { attempt } from '@/components/ui/action-form'
import { draftsFor } from '@/components/ui/drafts'
import type { ActionResult } from '@/lib/action-result'
import { fileProblem } from '@/lib/messages/attachments'

interface Draft {
  text: string
  files: File[]
  expected: string
  project: string
  due: string
  clientId?: string
}

export interface Message extends Pick<Draft, 'text' | 'files'> {
  clientId: string
  to: string
}

const EMPTY: Draft = { text: '', files: [], expected: '', project: '', due: '' }
const drafts = draftsFor<Draft>((draft) => !draft.text && !draft.files.length && !draft.expected && !draft.project && !draft.due)

export type SpaceDraft = ReturnType<typeof useSpaceDraft>

export const useSpaceDraft = (place: string[], { to = '', suggestion = '' }: { to?: string; suggestion?: string } = {}) => {
  const key = (target: string) => [...place, target].join('/')
  const blank = { ...EMPTY, text: suggestion }
  const [target, setTarget] = useState(to)
  const [draft, setDraft] = useState(() => drafts.read(key(to)) ?? blank)
  const [reviewing, setReviewing] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')

  const save = (next: Draft) => {
    setDraft(next)
    drafts.save(key(target), next)
  }
  const change = (changes: Partial<Draft>) => {
    setNotice('')
    save({ ...draft, ...changes, clientId: undefined })
  }
  const field = (name: 'text' | 'expected' | 'project' | 'due') => ({
    value: draft[name],
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      change({ [name]: event.target.value })
    },
  })
  const select = (value: string, current: string) => {
    const next = drafts.read(key(value))
    const previous = drafts.read(key(target))
    const carried = !target && !next && previous && previous.clientId === undefined ? previous : undefined
    const restored = next ? 'Bozza ripristinata.' : ''
    if (carried) {
      drafts.remove(key(''))
      drafts.save(key(value), carried)
    }
    const outcome = previous ? `Bozza salvata per ${current}.` : restored
    setNotice(carried ? '' : outcome)
    setDraft(carried ?? next ?? blank)
    setTarget(value)
    setProblem('')
  }
  const attach = (added: File[]) => {
    const files = [...draft.files, ...added]
    const issue = fileProblem(files)
    setProblem(issue ?? '')
    if (issue === null) {
      change({ files })
    }
  }
  const detach = (index: number) => {
    setProblem('')
    change({ files: draft.files.filter((_, position) => position !== index) })
  }
  const handleClear = () => {
    drafts.remove(key(target))
    setDraft(EMPTY)
    setNotice('')
    setProblem('')
    setReviewing(false)
  }
  const sending = (action: (message: Message) => Promise<ActionResult>) => async () => {
    const sent = { ...draft, clientId: draft.clientId ?? crypto.randomUUID() }
    setDraft(sent)
    drafts.remove(key(target))
    const result = await attempt(async () => await action({ clientId: sent.clientId, text: sent.text, files: sent.files, to: target }))
    if (!result.ok) {
      drafts.save(key(target), sent)
    }
    return result
  }
  return {
    ...draft,
    target,
    reviewing,
    notice,
    problem,
    field,
    select,
    attach,
    detach,
    sending,
    handleClear,
    handleReview: () => {
      setReviewing(!reviewing)
    },
    handleDismissProblem: () => {
      setProblem('')
    },
  }
}

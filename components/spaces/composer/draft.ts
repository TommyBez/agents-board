import { useState } from 'react'
import { unstable_rethrow } from 'next/navigation'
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

const EMPTY: Draft = { text: '', files: [], expected: '', project: '', due: '' }
const drafts = draftsFor<Draft>('space', (draft) => !draft.text && !draft.files.length && !draft.expected && !draft.project && !draft.due)

export type SpaceDraft = ReturnType<typeof useSpaceDraft>

export function useSpaceDraft(place: string[], { to = '', suggestion = '' }: { to?: string; suggestion?: string } = {}) {
  const key = (target: string) => [...place, target].join('/')
  const blank = { ...EMPTY, text: suggestion }
  const [target, setTarget] = useState(to)
  const [draft, setDraft] = useState(() => drafts.read(key(to)) ?? blank)
  const [reviewing, review] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')

  function save(next: Draft) {
    setDraft(next)
    drafts.save(key(target), next)
  }
  function change(changes: Partial<Draft>) {
    setNotice('')
    save({ ...draft, ...changes, clientId: undefined })
  }
  function select(value: string, current: string) {
    const next = drafts.read(key(value))
    const previous = drafts.read(key(target))
    const carried = !target && !next && previous && !previous.clientId ? previous : undefined
    if (carried) {
      drafts.remove(key(''))
      drafts.save(key(value), carried)
    }
    setNotice(carried ? '' : previous ? `Bozza salvata per ${current}.` : next ? 'Bozza ripristinata.' : '')
    setDraft(carried ?? next ?? blank)
    setTarget(value)
    setProblem('')
  }
  function attach(added: File[]) {
    const files = [...draft.files, ...added]
    const issue = fileProblem(files)
    setProblem(issue ?? '')
    if (!issue) change({ files })
  }
  function detach(index: number) {
    setProblem('')
    change({ files: draft.files.filter((_, position) => position !== index) })
  }
  function sendId() {
    const clientId = draft.clientId ?? crypto.randomUUID()
    save({ ...draft, clientId })
    return clientId
  }
  function clear() {
    drafts.remove(key(target))
    setDraft(EMPTY)
    setNotice('')
    setProblem('')
    review(false)
  }
  function sending(action: () => Promise<ActionResult>) {
    return async () => {
      const result = action()
      const kept = drafts.read(key(target))
      drafts.remove(key(target))
      const restore = () => {
        if (kept) drafts.save(key(target), kept)
      }
      try {
        const done = await result
        if (!done.ok) restore()
        return done
      } catch (error) {
        unstable_rethrow(error)
        restore()
        throw error
      }
    }
  }
  return {
    ...draft,
    target,
    reviewing,
    notice,
    problem,
    change,
    select,
    attach,
    detach,
    review,
    sendId,
    clear,
    sending,
    dismissProblem: () => setProblem(''),
  }
}

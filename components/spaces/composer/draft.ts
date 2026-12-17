'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { draftStore } from '@/components/ui/draft-store'
import type { ActionDone } from '@/components/ui/use-action'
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
const drafts = draftStore<Draft>((draft) => !draft.text && !draft.files.length && !draft.expected && !draft.project && !draft.due)

export type SpaceDraft = ReturnType<typeof useSpaceDraft>

export function useSpaceDraft(place: string[], { to = '', suggestion = '' }: { to?: string; suggestion?: string } = {}) {
  const router = useRouter()
  const key = (target: string) => ['space', ...place, target].join('/')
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
  const sent: ActionDone = ({ href }) => {
    clear()
    router.push(href!)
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
    sent,
    dismissProblem: () => setProblem(''),
  }
}

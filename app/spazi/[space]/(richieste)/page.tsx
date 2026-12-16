import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Eye } from 'lucide-react'
import { Fresh } from '@/components/fresh'
import { Directory } from '@/components/spaces/people'
import { SkeletonForQuery } from '@/components/spaces/query'
import { Requests } from '@/components/spaces/requests'
import { DirectorySkeleton, FeedSkeleton, ThreadSkeleton } from '@/components/spaces/skeletons'
import { ThreadPanel } from '@/components/spaces/thread'
import { isStalePage } from '@/lib/api-route'
import { asBoardError } from '@/lib/board/errors'
import { pool } from '@/lib/db'
import { MAX_CURSOR } from '@/lib/inputs'
import { spaceReturn } from '@/lib/spaces/navigation'
import { requireOnboardedUser } from '@/lib/session'
import { spaceFor } from '@/lib/spaces/access'
import { humanActor } from '@/lib/spaces/actor'
import { participants, webName } from '@/lib/spaces/directory'
import { activity, FILTERS, sharedThread, type Filter } from '@/lib/spaces/feed'
import { spacePath } from '@/lib/spaces/model'
import { validProject } from '@/lib/tasks/labels'

export const metadata = { title: 'Richieste — T-Board' }
interface SpacePageProps {
  params: Promise<{ space: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default function SpacePage(props: SpacePageProps) {
  return (
    <Fresh>
      <Suspense
        fallback={<SkeletonForQuery feed={<FeedSkeleton />} thread={<ThreadSkeleton />} directory={<DirectorySkeleton />} />}
      >
        <SpaceContent {...props} />
      </Suspense>
    </Fresh>
  )
}

async function SpaceContent({ params, searchParams }: SpacePageProps) {
  const [{ space: path }, query] = await Promise.all([params, searchParams])
  const target = spaceReturn({ spazio: path, thread: query.thread })
  if (!target) notFound()
  const me = await requireOnboardedUser(target.query)
  const field = (key: string) => (typeof query[key] === 'string' ? query[key].trim() : '')
  const original = await spaceFor(pool, me.userId, path)
  if (!original) notFound()
  const actor = await humanActor(me, path)
  const preview = original.manager && field('anteprima') === '1'
  const space = preview ? { ...original, side: 'client' as const, manager: false, contact: false, welcomed: false } : original
  const url = spacePath(path)
  const thread = field('thread')
  const filter = Object.hasOwn(FILTERS, field('filtro')) ? (field('filtro') as Filter) : 'all'
  const project = validProject(field('progetto')) ? field('progetto') : ''
  const q = field('q').slice(0, 200)
  const before = field('prima')
  const current = new URLSearchParams()
  if (preview) current.set('anteprima', '1')
  if (q.length >= 2) current.set('q', q)
  if (before) current.set('prima', before)
  if (project) current.set('progetto', project)
  if (filter !== 'all') current.set('filtro', filter)
  function destination(update: Record<string, string> = {}) {
    const next = new URLSearchParams(current)
    for (const [name, value] of Object.entries(update)) {
      if (value) next.set(name, value)
      else next.delete(name)
    }
    return url + (next.size ? '?' + next.toString() : '')
  }
  const recover = () => redirect(destination({ prima: '', pagina: 'scaduta' }))
  async function loadPeople() {
    const contacts = await participants(original!, actor.identities)
    return contacts.map((person) => (person.via ? { ...person, name: webName(person.name) } : person))
  }
  function loadFeed() {
    return activity(actor, { q: q.length >= 2 ? q : undefined, before: before || undefined, project: project || undefined }).catch((error) => {
      if (before && (isStalePage(error) || asBoardError(error)?.status === 400)) return recover()
      throw error
    })
  }
  async function content() {
    if (field('vista') === 'persone') return <Directory space={space} people={await loadPeople()} preview={preview} viewer={me.handle} />
    if (thread)
      return (
        <ThreadPanel
          id={thread}
          actor={actor}
          people={loadPeople()}
          thread={sharedThread(actor, thread, field('dopo') || undefined)}
          preview={preview}
          back={destination()}
          discuss={field('interno') === '1'}
          fromInside={field('risposta') === '1'}
        />
      )
    if (before.length > MAX_CURSOR) recover()
    const write = field('scrivi')
    return (
      <Requests
        me={me}
        space={space}
        preview={preview}
        people={loadPeople()}
        feed={loadFeed()}
        destination={destination}
        back={current.toString()}
        query={{
          q,
          before,
          project,
          filter,
          expired: field('pagina') === 'scaduta',
          write: preview ? undefined : write === 'incarico' ? 'assign' : write === 'messaggio' ? 'post' : undefined,
          to: field('a'),
          example: field('esempio') === '1',
        }}
      />
    )
  }
  return (
    <>
      {preview && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#222c50] px-4 py-3 text-sm text-white">
          <span className="flex items-center gap-2">
            <Eye size={16} />
            Anteprima cliente · sola lettura
          </span>
          <Link className="font-semibold underline" href={url + '/accessi'}>
            Torna agli accessi
          </Link>
        </div>
      )}
      {await content()}
    </>
  )
}

import { Suspense } from 'react'
import { heading } from '@/components/spaces/panel'
import { Directory } from '@/components/spaces/people'
import { DirectorySkeleton } from '@/components/spaces/skeletons'
import { isPreview } from '@/lib/spaces/routes'
import { SpacePreview } from '../preview'
import { spaceSession } from '../space'

export const metadata = { title: 'Persone e agenti — T-Board' }

interface PeoplePageProps {
  params: Promise<{ space: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default function PeoplePage({ params, searchParams }: PeoplePageProps) {
  const route = Promise.all([params, searchParams]).then(([{ space }, query]) => ({ path: space, preview: isPreview(query) }))
  return (
    <>
      <Suspense fallback={null}>
        {route.then(({ path, preview }) => preview && <SpacePreview path={path} thread="" />)}
      </Suspense>
      <h1 className={heading}>Chi può leggere</h1>
      <Suspense fallback={<DirectorySkeleton />}>
        {route.then(({ path, preview }) => (
          <People path={path} preview={preview} />
        ))}
      </Suspense>
    </>
  )
}

async function People({ path, preview }: { path: string; preview: boolean }) {
  const { space, actor, viewer } = await spaceSession(path, preview, '')
  return <Directory space={space} viewer={viewer} people={await actor.people()} />
}

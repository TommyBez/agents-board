import { Suspense } from 'react'

import { heading } from '@/components/spaces/layouts'
import { Directory } from '@/components/spaces/people'
import { DirectorySkeleton } from '@/components/spaces/skeletons'

import { SpacePreview } from '../preview'

export const metadata = { title: 'Persone e agenti — T-Board' }

export default function PeoplePage(props: PageProps<'/spazi/[space]/persone'>) {
  return (
    <>
      <SpacePreview {...props} />
      <h1 className={heading}>Chi può leggere</h1>
      <Suspense fallback={<DirectorySkeleton />}>
        <Directory {...props} />
      </Suspense>
    </>
  )
}

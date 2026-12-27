import { redirect } from 'next/navigation'

import { Entering } from '@/components/entering'
import { spaceEntry } from '@/lib/spaces/routes'

import { spaceSession } from './workspace'

type Params = Promise<{ space: string }>

const Enter = async ({ params }: { params: Params }): Promise<never> => {
  const { space } = await params
  const session = await spaceSession(space)
  redirect(spaceEntry(session.space))
}

export default function SpacePage({ params }: { params: Params }) {
  return (
    <Entering>
      <Enter params={params} />
    </Entering>
  )
}

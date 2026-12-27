import { notFound, redirect } from 'next/navigation'

import { Entering } from '@/components/entering'
import { rootContaining } from '@/lib/board/threads'
import { requireOnboardedUser } from '@/lib/session'
import { isOpen } from '@/lib/spaces/access'
import { accessPath, returnTo, threadPath } from '@/lib/spaces/routes'

import { realSession } from '../../workspace'

interface OpenPageProps {
  params: Promise<{ space: string; id: string }>
}

const Open = async ({ params }: OpenPageProps): Promise<never> => {
  const { space, id } = await params
  const target = returnTo(space, { message: id }) ?? notFound()
  await requireOnboardedUser(target)
  const { space: place, access } = await realSession(space)
  if (!isOpen(place)) {
    redirect(accessPath(space))
  }
  const root = (await rootContaining(id, access)) ?? notFound()
  redirect(threadPath(space, access.at(root.channel).name, id))
}

export default function OpenPage({ params }: OpenPageProps) {
  return (
    <Entering>
      <Open params={params} />
    </Entering>
  )
}

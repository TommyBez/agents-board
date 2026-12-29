import 'server-only'
import type { SessionMember } from '@/lib/session'
import type { SpaceOption } from '@/lib/spaces/model'
import { overview } from '@/lib/spaces/overview'

import { HomeTriage } from './home-triage'

interface SpaceOverviewProps {
  me: SessionMember
  spaces: SpaceOption[]
  depth: number
}

export const SpaceOverview = async ({ me, spaces, depth }: SpaceOverviewProps) => {
  const data = await overview(me, depth)
  return <HomeTriage spaces={spaces} data={data} depth={depth} />
}

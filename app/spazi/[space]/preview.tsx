import { PreviewBanner } from '@/components/spaces/frame'

import { spaceSession } from './space'

export const SpacePreview = async ({ path, thread }: { path: string; thread: string }) => {
  const { me } = await spaceSession(path, true, thread)
  return !me && <PreviewBanner space={path} />
}

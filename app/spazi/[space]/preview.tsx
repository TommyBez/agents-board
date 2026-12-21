import { PreviewBanner } from '@/components/spaces/frame'

import { spaceSession } from './space'

export const SpacePreview = async ({ path, thread }: { path: string; thread: string }) => {
  const { viewer } = await spaceSession(path, true, thread)
  return viewer.preview && <PreviewBanner space={path} />
}

import { Eye } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'

import { accessPath } from '@/lib/spaces/routes'

import type { SpacePageProps } from './space'
import { spaceRoute, spaceSession } from './space'

export const SpacePreview = (props: SpacePageProps) => (
  <Suspense fallback={null}>
    {spaceRoute(props).then(async ({ path, thread, query }) => {
      if (!query.preview) {
        return null
      }
      const { me } = await spaceSession(path, true, thread)
      return (
        !me && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#222c50] px-4 py-3 text-sm text-white">
            <span className="flex items-center gap-2">
              <Eye size={16} />
              Anteprima cliente · sola lettura
            </span>
            <Link className="font-semibold underline" href={accessPath(path)}>
              Torna agli accessi
            </Link>
          </div>
        )
      )
    })}
  </Suspense>
)

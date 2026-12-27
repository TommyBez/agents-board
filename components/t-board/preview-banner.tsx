import { Eye } from 'lucide-react'

import { ActionForm } from '@/components/ui/action-form'
import { endPreview } from '@/lib/spaces/actions'
import { spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'

export const PreviewBanner = ({ space }: { space: Space }) => (
  <aside
    aria-label="Anteprima"
    className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 bg-[#222c50] px-4 py-2 text-sm text-white sm:px-6"
  >
    <p className="flex min-w-0 flex-1 basis-64 items-start gap-2 wrap-anywhere">
      <Eye size={16} aria-hidden className="mt-0.5 shrink-0" />
      Stai vedendo {spaceTitle(space)} come il cliente. Vedi solo i canali pubblici e non puoi scrivere.
    </p>
    <ActionForm action={endPreview.bind(null, { space: space.path })}>
      <button type="submit" className="min-h-8 font-semibold underline">
        Esci dall’anteprima
      </button>
    </ActionForm>
  </aside>
)

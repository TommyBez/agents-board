import Link from 'next/link'

import { NavigationButton } from '@/components/t-board/panel-header'
import { HOME_PATH } from '@/lib/channels/routes'

export default function WorkspaceNotFound() {
  return (
    <main className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:p-6">
      <NavigationButton />
      <p>Questa pagina non è disponibile.</p>
      <Link href={HOME_PATH} className="text-primary font-medium hover:underline">
        Torna a #generale
      </Link>
    </main>
  )
}

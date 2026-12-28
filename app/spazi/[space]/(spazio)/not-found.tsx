import { HomeLink } from '@/components/t-board/home-link'
import { NavigationButton } from '@/components/t-board/panel-header'

export default function WorkspaceNotFound() {
  return (
    <main className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:p-6">
      <NavigationButton />
      <p>Questa pagina non è disponibile.</p>
      <HomeLink />
    </main>
  )
}

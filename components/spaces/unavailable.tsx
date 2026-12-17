import Link from 'next/link'
import { ArrowLeft, RefreshCw } from 'lucide-react'
import { Brand } from '@/components/brand'
import { SPACES } from '@/lib/spaces/routes'

export function SpaceUnavailable({ retry }: { retry?: () => void }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-sidebar px-4 py-10">
      <Brand />
      <section className="w-full max-w-[440px] rounded-2xl border bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight">{retry ? 'Connessione interrotta' : 'Pagina non disponibile'}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
          {retry ? 'Controlla la conversazione prima di ripetere un invio.' : 'Controlla il link e l’account attivo.'}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {retry && (
            <button className="button primary" onClick={retry}>
              <RefreshCw />
              Riprova
            </button>
          )}
          <Link className={retry ? 'button' : 'button primary'} href={SPACES}>
            <ArrowLeft />I miei spazi
          </Link>
        </div>
      </section>
    </main>
  )
}

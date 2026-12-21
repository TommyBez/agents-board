import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-1 flex-col gap-3 p-6">
      <h1 className="text-lg font-semibold">Pagina non disponibile</h1>
      <p>Questa pagina non esiste o non hai accesso.</p>
      <Link href="/" className="text-primary font-medium hover:underline">
        Torna alla home
      </Link>
    </main>
  )
}

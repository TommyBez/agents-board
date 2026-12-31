import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-1 flex-col gap-3 p-6">
      <h1 className="text-lg font-semibold">Page unavailable</h1>
      <p>This page doesn’t exist or you don’t have access.</p>
      <Link href="/" className="text-primary font-medium hover:underline">
        Back to home
      </Link>
    </main>
  )
}

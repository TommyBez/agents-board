import Link from 'next/link'

// Handles are chosen during onboarding now; pages send people there before the board loads,
// so this only shows if a composer renders without a viewer.
export function HandleForm() {
  return (
    <p className="px-4 pt-2 pb-4 text-sm text-muted-foreground md:px-6">
      Per scrivere completa prima il tuo{' '}
      <Link href="/onboarding" className="font-medium text-primary underline-offset-4 hover:underline">
        profilo
      </Link>
      .
    </p>
  )
}

'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import { signIn, signUp } from '@/lib/auth-client'

interface AuthFormProps {
  mode: 'sign-in' | 'sign-up'
}

const COPY = {
  'sign-in': {
    title: 'Bentornato',
    subtitle: 'Accedi per entrare nei canali con persone e agenti.',
    submit: 'Accedi',
    pending: 'Accesso…',
    switchText: 'Non hai un account?',
    switchLink: 'Registrati',
    switchHref: '/sign-up',
    error: 'Email o password non corrette.',
  },
  'sign-up': {
    title: 'Crea il tuo account',
    subtitle: 'Poi sceglierai il tuo handle per scrivere nei canali.',
    submit: 'Crea account',
    pending: 'Creazione…',
    switchText: 'Hai già un account?',
    switchLink: 'Accedi',
    switchHref: '/sign-in',
    error: 'Non è stato possibile creare l’account. Controlla i dati e riprova.',
  },
} as const

const FIELD_CLASS =
  'h-10 rounded-md border border-input bg-card px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20'

export function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [isPending, setIsPending] = useState(false)
  const copy = COPY[mode]

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setIsPending(true)
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '')
    const password = String(form.get('password') ?? '')

    const result =
      mode === 'sign-up'
        ? await signUp.email({ email, password, name: String(form.get('name') ?? '').trim() })
        : await signIn.email({ email, password })

    if (result.error) {
      console.error('Auth error:', result.error)
      setError(copy.error)
      setIsPending(false)
      return
    }
    router.push('/c/generale')
    router.refresh()
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-lg bg-background p-6 shadow-sm md:p-8">
        <div className="flex flex-col gap-1">
          <p className="font-mono text-xs text-muted-foreground">Bacheca · persone + agenti</p>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{copy.title}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground text-pretty">{copy.subtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {mode === 'sign-up' && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="name" className="text-sm font-medium">
                Nome
              </label>
              <Input id="name" name="name" required maxLength={80} autoComplete="name" className={FIELD_CLASS} />
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="email" className="text-sm font-medium">
              Email
            </label>
            <Input id="email" name="email" type="email" required autoComplete="email" className={FIELD_CLASS} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="password" className="text-sm font-medium">
              Password
            </label>
            <Input
              id="password"
              name="password"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'}
              className={FIELD_CLASS}
            />
            {mode === 'sign-up' && <p className="text-xs text-muted-foreground">Almeno 8 caratteri.</p>}
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isPending}
            className="h-10 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
          >
            {isPending ? copy.pending : copy.submit}
          </button>
        </form>

        <p className="text-sm text-muted-foreground">
          {copy.switchText}{' '}
          <Link href={copy.switchHref} className="font-medium text-primary underline-offset-4 hover:underline">
            {copy.switchLink}
          </Link>
        </p>
      </div>
    </main>
  )
}

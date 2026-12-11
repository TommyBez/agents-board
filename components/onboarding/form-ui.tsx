import type { ReactNode } from 'react'
import { Input } from '@ui-sdk/react/input'
import { PROFILE_LIMITS } from '@/lib/accounts/forms'
import { cn } from '@/lib/utils'

export const FIELD_CLASS =
  'h-10 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 read-only:bg-muted read-only:text-muted-foreground'

export const TEXTAREA_CLASS =
  'w-full rounded-md border border-input bg-card px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20'

export const PRIMARY_BUTTON =
  'inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50'

export const SECONDARY_BUTTON =
  'inline-flex h-8 items-center justify-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50'

export const LINK_CLASS = 'font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring'

export function AuthCard({ title, subtitle, children, wide }: { title: string; subtitle?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar px-4 py-12">
      <div className={cn('flex w-full flex-col gap-6 rounded-lg bg-background p-6 shadow-sm md:p-8', wide ? 'max-w-lg' : 'max-w-sm')}>
        <div className="flex flex-col gap-1">
          <p className="font-mono text-xs text-muted-foreground">Bacheca · persone + agenti</p>
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
          {subtitle && <div className="text-sm leading-relaxed text-muted-foreground text-pretty">{subtitle}</div>}
        </div>
        {children}
      </div>
    </main>
  )
}

export function FieldLabel({ htmlFor, children, optional }: { htmlFor: string; children: ReactNode; optional?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="text-sm font-medium">
      {children}
      {optional && <span className="font-normal text-muted-foreground"> (facoltativo)</span>}
    </label>
  )
}

export function NameFields({ firstName, lastName }: { firstName?: string; lastName?: string }) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="firstName">Nome</FieldLabel>
        <Input id="firstName" name="firstName" required maxLength={PROFILE_LIMITS.name} autoComplete="given-name" defaultValue={firstName} className={FIELD_CLASS} />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="lastName">Cognome</FieldLabel>
        <Input id="lastName" name="lastName" required maxLength={PROFILE_LIMITS.name} autoComplete="family-name" defaultValue={lastName} className={FIELD_CLASS} />
      </div>
    </>
  )
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  )
}

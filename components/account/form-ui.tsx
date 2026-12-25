import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import { Check } from 'lucide-react'
import Link from 'next/link'
import type { ComponentProps, ReactElement, ReactNode } from 'react'

import { Brand } from '@/components/brand'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { PROFILE_LIMITS } from '@/lib/accounts/profile'
import type { PersonName } from '@/lib/accounts/profile'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { cn } from '@/lib/utils'

import { WorkspacePreview } from './workspace-preview'

export const FIELD_CLASS = 'field h-11 px-3 text-[15px] read-only:bg-muted read-only:text-muted-foreground'

export const EMAIL_INPUT = { name: 'email', type: 'email', required: true, maxLength: EMAIL_MAX_LENGTH } as const

export const PRIMARY_BUTTON = 'button primary h-11 gap-2 text-[15px] font-semibold'

export const SECONDARY_BUTTON =
  'inline-flex h-8 items-center justify-center gap-1 rounded-md border border-border bg-card px-2.5 text-xs font-medium hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50'

export const LINK_CLASS = 'font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring'

export const SubmitButton = ({ pending, label, working = 'Invio…' }: { pending: boolean; label: string; working?: string }) => (
  <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
    {pending ? working : label}
  </button>
)

export const TextLink = (link: ComponentProps<typeof Link>) => <Link {...link} className={LINK_CLASS} />

export const SignInLink = () => <TextLink href={ACCOUNT_PATHS.signIn}>Accedi</TextLink>

export const AuthCard = ({
  title,
  subtitle,
  children,
  wide = false,
  step,
}: {
  title: ReactNode
  subtitle?: ReactElement | string
  children: ReactNode
  wide?: boolean
  step?: 1 | 2 | 3
}) => {
  const heading = (
    <div className="space-y-2">
      {step && (
        <ol className="mb-6 flex items-center gap-2 text-[13px]" aria-label="Primo accesso">
          {['Invito', 'Codice', 'Profilo'].map((label, index) => (
            <li
              key={label}
              aria-current={index + 1 === step ? 'step' : undefined}
              className={cn('flex items-center gap-1.5', index + 1 === step ? 'text-primary font-semibold' : 'text-muted-foreground')}
            >
              {index > 0 && <span aria-hidden className="bg-input mr-0.5 h-px w-3 sm:w-5" />}
              {index + 1 < step && <Check size={14} className="text-emerald-700" aria-label="Completato" />}
              {label}
            </li>
          ))}
        </ol>
      )}
      <h1 className="text-[30px] leading-tight font-semibold tracking-[-.04em] text-balance">{title}</h1>
      {subtitle !== undefined && <div className="text-muted-foreground text-[15px] leading-relaxed text-pretty">{subtitle}</div>}
    </div>
  )
  if (wide) {
    return (
      <main className="bg-sidebar min-h-dvh px-4 py-8 md:py-12">
        <div className="mx-auto flex max-w-[680px] flex-col gap-6 rounded-[20px] border bg-white p-5 shadow-sm sm:p-9">
          <Brand />
          {heading}
          {children}
        </div>
      </main>
    )
  }
  return (
    <main className="flex min-h-dvh bg-white p-3 lg:p-5">
      <div className="relative flex min-w-0 flex-1 flex-col items-center justify-center px-4 py-10 sm:px-10">
        <div className="flex w-full max-w-[390px] flex-col gap-6">
          <Brand className="mb-5 text-[26px] [&_img]:size-10" />
          {heading}
          {children}
        </div>
      </div>
      <WorkspacePreview />
    </main>
  )
}

export const FieldLabel = ({ htmlFor, children }: { htmlFor: string; children: ReactNode }) => (
  <label htmlFor={htmlFor} className="text-sm font-medium">
    {children}
  </label>
)

export const TextField = ({ label, name, ...input }: ComponentProps<typeof Input> & { label: string; name: string }) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <FieldLabel htmlFor={name}>{label}</FieldLabel>
    <Input id={name} name={name} className={FIELD_CLASS} {...input} />
  </div>
)

export const OptionalTextArea = ({ label, name, ...area }: ComponentProps<typeof Textarea> & { label: string; name: string }) => (
  <div className="flex flex-col gap-1.5">
    <FieldLabel htmlFor={name}>
      {label}
      <span className="text-muted-foreground font-normal"> (facoltativo)</span>
    </FieldLabel>
    <Textarea
      id={name}
      name={name}
      rows={3}
      className="border-input bg-card focus:border-primary focus:ring-primary/20 w-full rounded-md border px-3 py-2 text-sm outline-none focus:ring-2"
      {...area}
    />
  </div>
)

const NAME_INPUT = { required: true, maxLength: PROFILE_LIMITS.name }

export const NameFields = ({ firstName, lastName }: PersonName) => (
  <>
    <TextField label="Nome" name="firstName" autoComplete="given-name" defaultValue={firstName} {...NAME_INPUT} />
    <TextField label="Cognome" name="lastName" autoComplete="family-name" defaultValue={lastName} {...NAME_INPUT} />
  </>
)

export const FormError = ({ message }: { message: string | null }) =>
  message !== null && (
    <p role="alert" className="text-destructive text-sm">
      {message}
    </p>
  )

export const InvalidInvite = () => (
  <AuthCard title="Invito non valido" subtitle="L’invito è scaduto, revocato o già usato.">
    <Link href={ACCOUNT_PATHS.requestInvite} className={PRIMARY_BUTTON}>
      Richiedi un nuovo invito
    </Link>
    <TextLink href={ACCOUNT_PATHS.signIn}>Ho già un account</TextLink>
  </AuthCard>
)

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'
import { SignInForm } from '@/components/auth-form'

export const metadata: Metadata = { title: 'Accedi — Bacheca' }

interface SignInPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const NOTICES: Record<string, string> = {
  'verify-failed': 'Il link di conferma non è valido o è scaduto. Accedi: ti invieremo un nuovo link.',
  suspended: 'Il tuo account è sospeso. Per informazioni contatta l’amministratore della bacheca.',
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const params = await searchParams
  // An OAuth authorization lands here with a signed query (sig, ba_param). Even a signed-in user must
  // see the form then (e.g. prompt=login), and the sign-in call continues the authorization.
  const oauth = typeof params.sig === 'string'
  if (!oauth && (await getSessionUser())) redirect('/c/generale')
  const notice = typeof params.notice === 'string' ? (NOTICES[params.notice] ?? null) : null
  return <SignInForm oauth={oauth} notice={notice} />
}

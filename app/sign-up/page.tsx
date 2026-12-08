import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'
import { AuthForm } from '@/components/auth-form'

export const metadata: Metadata = { title: 'Registrati — Bacheca' }

export default async function SignUpPage() {
  if (await getSessionUser()) redirect('/c/generale')
  return <AuthForm mode="sign-up" />
}

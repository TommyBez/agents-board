import { notFound, redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'

// Old address (used in the admin notification email): the invites live on the admin page.
export default async function AdminInvitesPage() {
  if (!(await getSessionUser())?.isAdmin) notFound()
  redirect('/admin#inviti')
}

import { HOME_PATH } from '@/lib/channels/routes'
import { redirect } from 'next/navigation'
import { requireOnboardedUser } from '@/lib/session'

export default async function Home() {
  await requireOnboardedUser()
  redirect(HOME_PATH)
}

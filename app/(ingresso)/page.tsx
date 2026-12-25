import { enter } from '@/lib/accounts/entry'
import { getSessionUser } from '@/lib/session'

export default async function Home() {
  return await enter(await getSessionUser())
}

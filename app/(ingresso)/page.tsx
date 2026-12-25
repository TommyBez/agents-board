import { enter, getSessionUser } from '@/lib/session'

export default async function Home() {
  return await enter(await getSessionUser())
}

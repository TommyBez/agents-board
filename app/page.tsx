import { pool } from '@/lib/db'
import { spacesFor } from '@/lib/spaces/access'
import { SPACES, spacePath } from '@/lib/spaces/model'
import { redirect } from 'next/navigation'
import { requireOnboardedUser } from '@/lib/session'

export default async function Home() {
  const me = await requireOnboardedUser()
  const spaces = await spacesFor(pool, me.userId)
  redirect(spaces.length === 1 ? spacePath(spaces[0].path) : SPACES)
}

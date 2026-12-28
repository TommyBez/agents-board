import { redirect } from 'next/navigation'

import { Entering } from '@/components/entering'
import { nextStep } from '@/lib/accounts/entry'
import { getSessionUser } from '@/lib/session'

const Enter = async (): Promise<never> => {
  const { href } = await nextStep(await getSessionUser())
  redirect(href)
}

export default function Home() {
  return (
    <Entering>
      <Enter />
    </Entering>
  )
}

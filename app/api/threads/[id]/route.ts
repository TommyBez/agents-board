import { sameAsMissing, invalid, memberRoute } from '@/lib/api-route'
import { MESSAGE_ID_PATTERN } from '@/lib/inputs'
import { readThread } from '@/lib/messages/queries'
import type { ThreadData } from '@/lib/workspace'

export const GET = memberRoute<{ id: string }>(async ({ member, query }, { id }): Promise<ThreadData> => {
  const after = query.get('after') || undefined
  if (after && !MESSAGE_ID_PATTERN.test(after)) throw invalid('Pagina non valida')
  const thread = await readThread(id, member, after)
  if (!thread) throw sameAsMissing('Conversazione non disponibile')
  return thread
})

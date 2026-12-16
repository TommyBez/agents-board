import { ACCOUNT_PATHS, withQuery } from '@/lib/accounts/routes'
import { MESSAGE_ID_PATTERN } from '@/lib/inputs'
import { SHARED_PATH, sharedThreadPath, spacePath } from './model'

export const agentSettingsPath = (path: string) => withQuery(ACCOUNT_PATHS.agents, new URLSearchParams({ spazio: path }).toString())

export function spaceReturn({ spazio, thread, agenti }: { spazio?: unknown; thread?: unknown; agenti?: unknown }) {
  if (typeof spazio !== 'string' || !SHARED_PATH.test(spazio)) return null
  const query = new URLSearchParams({ spazio })
  let href = spacePath(spazio)
  if (typeof thread === 'string' && MESSAGE_ID_PATTERN.test(thread)) {
    query.set('thread', thread)
    href = sharedThreadPath(spazio, thread)
  } else if (agenti === '1') {
    query.set('agenti', '1')
    href = agentSettingsPath(spazio)
  }
  return { href, query: query.toString() }
}

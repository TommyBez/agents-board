import { MESSAGE_ID_PATTERN } from '../board/limits'
import { spaceEntry } from '../channels/routes'
import { isShared, SHARED_PATH } from './identity'
import { agentSettingsPath, CONVERSATION, RETURN_PARAM, sharedThreadPath } from './routes'

const AGENTS = { param: 'agenti', on: '1' } as const

export interface ReturnTarget {
  space: string
  href: string
  query: string
}

export const returnTo = (space: unknown, { thread, agents }: { thread?: unknown; agents?: boolean } = {}): ReturnTarget | null => {
  if (typeof space !== 'string' || (isShared(space) && !SHARED_PATH.test(space))) {
    return null
  }
  const query = new URLSearchParams({ [RETURN_PARAM]: space })
  let href = spaceEntry({ path: space })
  if (isShared(space) && typeof thread === 'string' && MESSAGE_ID_PATTERN.test(thread)) {
    query.set(CONVERSATION, thread)
    href = sharedThreadPath(space, thread)
  } else if (agents === true) {
    query.set(AGENTS.param, AGENTS.on)
    href = agentSettingsPath(space)
  }
  return { space, href, query: query.toString() }
}

export const spaceReturn = (params: Readonly<Record<string, unknown>>): ReturnTarget | null =>
  returnTo(params[RETURN_PARAM], { thread: params[CONVERSATION], agents: params[AGENTS.param] === AGENTS.on })

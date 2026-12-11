import type { MessageView } from '@vercel/board'
import { DEV_PROFILE } from '../agents'
import { isProfileAuthor, profileActor } from '../board/connection'
import { mentionsProfile } from '../board/mention-text'

export const DISPATCH_PATH = '/eve/v1/bacheca/dispatch'
export const THINKING_REACTION = 'eyes'

export function devActor(appPrincipal: string): string {
  return `${appPrincipal}+${DEV_PROFILE}`
}

export function mentionsDev(text: string): boolean {
  return mentionsProfile(text, DEV_PROFILE)
}

// Board can promote a thread to a task without changing the original instructions.
export function ownsTaskInstructions(root: Pick<MessageView, 'task' | 'by'>, principal: string, handle: string): boolean {
  if (!root.task || !isProfileAuthor(root.by, principal, handle)) return false
  return root.task.owner === root.by.principal && root.task.by.toLowerCase() === profileActor(principal, handle).toLowerCase()
}

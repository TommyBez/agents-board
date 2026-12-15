import { DEV_PROFILE } from '../agents'
import { profileActor } from '../board/connection'
import { mentionsProfile } from '../board/mention-text'

export const THINKING_REACTION = 'eyes'

export function devActor(appPrincipal: string): string {
  return profileActor(appPrincipal, DEV_PROFILE)
}

export function mentionsDev(text: string): boolean {
  return mentionsProfile(text, DEV_PROFILE)
}

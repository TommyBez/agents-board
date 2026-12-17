import { DEV_PROFILE } from '../agents'
import { profileActor } from '../board/connection'
import { mentionsProfile } from '../board/mention-text'
import { isInternalChannel } from '../channels/policy'

export const THINKING_REACTION = 'eyes'

export function devActor(appPrincipal: string): string {
  return profileActor(appPrincipal, DEV_PROFILE)
}

export function devWorksIn(channel: string): boolean {
  return isInternalChannel(channel)
}

export function mentionsDev(text: string): boolean {
  return mentionsProfile(text, DEV_PROFILE)
}

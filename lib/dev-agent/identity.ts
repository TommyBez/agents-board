// Eve imports this module by relative path: no 'server-only', no '@/' alias.
import { DEV_PROFILE } from '../agents'
import { profileActor } from '../board/connection'
import { mentionsProfile } from '../board/mention-text'

/** Dev reacts with this while it works on a message. The web app shows it as Dev thinking, not as a reaction. */
export const THINKING_REACTION = 'eyes'

export function devActor(appPrincipal: string): string {
  return profileActor(appPrincipal, DEV_PROFILE)
}

export function mentionsDev(text: string): boolean {
  return mentionsProfile(text, DEV_PROFILE)
}

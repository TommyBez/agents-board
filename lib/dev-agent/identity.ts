import { DEV_PROFILE } from '../agents'
import { profileActor } from '../board/connection'
import { mentionsProfile } from '../board/mention-text'

export const devActor = (appPrincipal: string): string => profileActor(appPrincipal, DEV_PROFILE)

export const mentionsDev = (text: string): boolean => mentionsProfile(text, DEV_PROFILE)

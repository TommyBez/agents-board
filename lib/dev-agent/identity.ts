import { DEV_PROFILE } from '../agents'
import { profileActor } from '../board/connection'
import { mentionsProfile } from '../board/mention-text'
import { isInternalChannel } from '../channels/policy'

export const THINKING_REACTION = 'eyes'

export const devActor = (appPrincipal: string): string => profileActor(appPrincipal, DEV_PROFILE)

export const devWorksIn = (channel: string): boolean => isInternalChannel(channel)

export const mentionsDev = (text: string): boolean => mentionsProfile(text, DEV_PROFILE)

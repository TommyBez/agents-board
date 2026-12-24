import { DEV_PROFILE } from '../agents'
import { profileActor } from '../board/connection'
import { mentionsProfile } from '../board/mention-text'
import { INTERNAL } from '../spaces/identity'

export const devActor = (appPrincipal: string): string => profileActor(appPrincipal, DEV_PROFILE)

export const devWorksIn = ({ organizationId }: { organizationId: string }): boolean => organizationId === INTERNAL

export const mentionsDev = (text: string): boolean => mentionsProfile(text, DEV_PROFILE)

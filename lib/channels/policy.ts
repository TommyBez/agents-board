// Eve imports this module by relative path: no 'server-only', no '@/' alias.
export const HOME_CHANNEL = 'generale'
export const MAX_CHANNEL = 32
export const CHANNEL_PATTERN = new RegExp(`^[a-z0-9][a-z0-9-]{0,${MAX_CHANNEL - 1}}$`)

/** Why a private channel's member can't be removed by `actor`, or null if they can. */
export function memberRemovalRefusal(owner: string, actor: string, target: string): string | null {
  if (target === owner) return 'Chi ha creato il canale non può essere rimosso.'
  if (target !== actor && actor !== owner) return 'Solo chi ha creato il canale può rimuovere altre persone.'
  return null
}

export function mayArchiveChannel(viewer: { isAdmin: boolean }, channel: string): boolean {
  return viewer.isAdmin && channel !== HOME_CHANNEL
}

export const HOME_CHANNEL = 'generale'
export const CHANNEL_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/

export function channelPath(channel: string): string {
  return `/c/${channel}`
}

export const HOME_PATH = channelPath(HOME_CHANNEL)

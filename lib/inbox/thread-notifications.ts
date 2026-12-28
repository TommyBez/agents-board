export type ThreadNotificationState = 'followed' | 'inherited' | 'muted'

export interface ThreadNotifications {
  state: ThreadNotificationState
  channelFollowed: boolean
}

export type ThreadNotificationAction = 'follow' | 'unfollow'

export interface ThreadNotificationChoice {
  action: ThreadNotificationAction
  title: string
  notice: string
}

export const coversChannel = (followed: string, channel: string): boolean =>
  followed === channel || (followed.endsWith('/') && channel.startsWith(followed))

export const effectiveThreadNotification = (
  resolved: ThreadNotifications,
  locallyMuted: boolean,
  optimistic?: ThreadNotificationState | null
): ThreadNotificationState => {
  if (optimistic !== undefined && optimistic !== null) {
    return optimistic
  }
  if (resolved.state === 'inherited' && locallyMuted) {
    return 'muted'
  }
  return resolved.state
}

export const threadNotificationView = (
  state: ThreadNotificationState,
  channelFollowed: boolean,
  channel: string
): {
  label: string
  status: string
  choices: ThreadNotificationChoice[]
} => {
  if (state === 'followed') {
    return {
      label: 'Notifiche conversazione: seguita',
      status: 'Segui questa conversazione',
      choices: [
        channelFollowed
          ? { action: 'unfollow', title: 'Silenzia conversazione', notice: 'Conversazione silenziata' }
          : { action: 'unfollow', title: 'Smetti di seguire', notice: 'Non segui più la conversazione' },
      ],
    }
  }
  if (state === 'inherited') {
    return {
      label: `Notifiche conversazione: dal canale #${channel}`,
      status: `Notifiche dal canale #${channel}`,
      choices: [
        { action: 'follow', title: 'Segui conversazione', notice: 'Ora segui la conversazione' },
        { action: 'unfollow', title: 'Silenzia conversazione', notice: 'Conversazione silenziata' },
      ],
    }
  }
  return {
    label: channelFollowed ? 'Notifiche conversazione: silenziata' : 'Notifiche conversazione: disattivate',
    status: channelFollowed ? 'Conversazione silenziata' : 'Notifiche disattivate',
    choices: [{ action: 'follow', title: 'Segui conversazione', notice: 'Ora segui la conversazione' }],
  }
}

export const JUMP_TO_LATEST_THRESHOLD = 72

export const needsJumpToLatest = ({
  scrollHeight,
  scrollTop,
  clientHeight,
  replies,
}: {
  scrollHeight: number
  scrollTop: number
  clientHeight: number
  replies: number
}): boolean => replies > 0 && scrollHeight - scrollTop - clientHeight >= JUMP_TO_LATEST_THRESHOLD

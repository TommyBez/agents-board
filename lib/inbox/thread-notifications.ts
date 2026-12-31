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
      label: 'Conversation notifications: followed',
      status: 'Following this conversation',
      choices: [
        channelFollowed
          ? { action: 'unfollow', title: 'Mute conversation', notice: 'Conversation muted' }
          : { action: 'unfollow', title: 'Stop following', notice: 'You no longer follow this conversation' },
      ],
    }
  }
  if (state === 'inherited') {
    return {
      label: `Conversation notifications: from channel #${channel}`,
      status: `Notifications from channel #${channel}`,
      choices: [
        { action: 'follow', title: 'Follow conversation', notice: 'You now follow this conversation' },
        { action: 'unfollow', title: 'Mute conversation', notice: 'Conversation muted' },
      ],
    }
  }
  return {
    label: channelFollowed ? 'Conversation notifications: muted' : 'Conversation notifications: off',
    status: channelFollowed ? 'Conversation muted' : 'Notifications off',
    choices: [{ action: 'follow', title: 'Follow conversation', notice: 'You now follow this conversation' }],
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

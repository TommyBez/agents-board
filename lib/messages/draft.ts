import type { Repeat } from './repeats'

export interface ChatDraft {
  text: string
  files: File[]
  at: string | null
  every: '' | Repeat
  noSync: boolean
  clientId?: string
}

export const EMPTY_CHAT_DRAFT: ChatDraft = {
  text: '',
  files: [],
  at: null,
  every: '',
  noSync: false,
}

export const isEmptyChatDraft = (draft: ChatDraft): boolean =>
  !draft.text && !draft.files.length && (draft.at ?? '') === '' && !draft.noSync

export interface ChatDraftTarget {
  space: string
  channel: string
  re?: string
  to?: string
}

export const chatDraftKey = ({ space, channel, re, to }: ChatDraftTarget): string =>
  JSON.stringify([space, channel, re ?? null, to ?? null])

export const SCHEDULE_FILES_NOTICE = 'Scheduled messages don’t support attachments.'
export const FILES_REQUIRE_IMMEDIATE_NOTICE = 'Attachments are only available for messages sent right away.'
export const SCHEDULE_REQUIRES_NO_FILES_NOTICE = 'To schedule the message, remove the attachments.'

export const composerScheduleRestriction = ({
  scheduledFiles,
  filesCount,
  scheduled,
}: {
  scheduledFiles: boolean
  filesCount: number
  scheduled: boolean
}) => ({
  filesBlocked: !scheduledFiles && scheduled,
  scheduleBlocked: !scheduledFiles && filesCount > 0,
})

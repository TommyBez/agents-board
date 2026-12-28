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

export const SCHEDULE_FILES_NOTICE = 'Gli invii programmati non supportano allegati.'
export const FILES_REQUIRE_IMMEDIATE_NOTICE = 'Gli allegati sono disponibili solo per l’invio immediato.'
export const SCHEDULE_REQUIRES_NO_FILES_NOTICE = 'Per programmare il messaggio, rimuovi gli allegati.'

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

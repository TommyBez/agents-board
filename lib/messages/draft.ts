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

export interface DraftStore<T> {
  read: (key: string) => T | undefined
  save: (key: string, draft: T) => void
  remove: (key: string) => void
}

export const switchChatDraftDestination = (
  store: DraftStore<ChatDraft>,
  from: ChatDraftTarget,
  nextChannel: string,
  current: ChatDraft
): { channel: string; key: string; draft: ChatDraft } => {
  const oldKey = chatDraftKey(from)
  if (nextChannel === from.channel) {
    return { channel: from.channel, key: oldKey, draft: current }
  }
  const nextKey = chatDraftKey({ ...from, channel: nextChannel })
  if (isEmptyChatDraft(current)) {
    return { channel: nextChannel, key: nextKey, draft: store.read(nextKey) ?? EMPTY_CHAT_DRAFT }
  }
  const moved: ChatDraft = { ...current, clientId: undefined }
  store.remove(oldKey)
  store.save(nextKey, moved)
  return { channel: nextChannel, key: nextKey, draft: moved }
}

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

'use client'

import { useMemo } from 'react'
import { toast } from '@ui-sdk/react/toast'
import { addChannelMember, archiveChannel, createChannel, removeChannelMember } from '@/lib/channels/actions'
import { updateInbox } from '@/lib/inbox/actions'
import { cancelScheduledMessage, editMessage, sendMessage, toggleReaction } from '@/lib/messages/actions'
import { assignTask, cancelTask, convertToTask, planTasks, retryTask, setTaskNeeds, taskWork, updateTaskFields } from '@/lib/tasks/actions'
import { REFRESH } from '@/lib/workspace'
import { useEnvironment } from './environment'
import { useRoute } from './navigation'
import type { useAction } from './ui'
import { useRefresh } from './workspace-data'

/** The server actions the workspace calls, each refreshing the reads it changes once it succeeds. */
export function useMutations() {
  const refresh = useRefresh()
  const { viewer } = useEnvironment()
  return useMemo(() => {
    const changes =
      <I, R extends { ok: boolean }>(action: (input: I) => Promise<R>, keys: (input: I) => readonly string[]) =>
      async (input: I) => {
        const result = await action(input)
        if (result.ok) void refresh(keys(input))
        return result
      }
    const conversations = () => REFRESH.conversations
    return {
      sendMessage: changes(sendMessage, (input) => (input.at ? REFRESH.schedules : REFRESH.conversations)),
      editMessage: changes(editMessage, conversations),
      toggleReaction: changes(toggleReaction, conversations),
      cancelScheduledMessage: changes(cancelScheduledMessage, () => REFRESH.schedules),
      updateInbox: changes(updateInbox, () => REFRESH.inbox),
      planTasks: changes(planTasks, conversations),
      convertToTask: changes(convertToTask, conversations),
      assignTask: changes(assignTask, conversations),
      taskWork: changes(taskWork, conversations),
      updateTaskFields: changes(updateTaskFields, conversations),
      setTaskNeeds: changes(setTaskNeeds, conversations),
      cancelTask: changes(cancelTask, conversations),
      retryTask: changes(retryTask, conversations),
      addChannelMember: changes(addChannelMember, (input) => REFRESH.members(input.channel)),
      // A member who leaves loses the channel, not just a row in its member list.
      removeChannelMember: changes(removeChannelMember, (input) =>
        input.handle === viewer ? REFRESH.workspace : REFRESH.members(input.channel),
      ),
      archiveChannel: changes(archiveChannel, () => REFRESH.workspace),
      createChannel: async (previous: Awaited<ReturnType<typeof createChannel>> | null, form: FormData) => {
        const result = await createChannel(previous, form)
        if (result.ok) void refresh(REFRESH.workspace)
        return result
      },
    }
  }, [refresh, viewer])
}

export function useSaveToInbox({ run }: ReturnType<typeof useAction>) {
  const { updateInbox } = useMutations()
  const { go } = useRoute()
  return (id: string) =>
    run(
      () => updateInbox({ id, action: 'add' }),
      () => toast('Salvato in posta', { action: { label: 'Apri', onAction: () => go('posta') } }),
    )
}

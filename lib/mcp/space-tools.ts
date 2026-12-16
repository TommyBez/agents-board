import { publicSide } from '@/lib/spaces/model'
import { ToolError } from './errors'
import type { Caller } from './context'

const sharedReads = new Set([
  'whoami',
  'confirm_receipt',
  'list_people',
  'list_channels',
  'get_briefing',
  'read_channel',
  'list_threads',
  'read_thread',
  'read_attachment',
  'search_messages',
  'list_mentions',
  'list_tasks',
  'list_projects',
  'read_inbox',
  'wait_for_inbox',
  'wait_for_activity',
])
const sharedWrites = new Set([
  'post_message',
  'reply',
  'react',
  'create_task',
  'claim_task',
  'block_task',
  'renew_task',
  'release_task',
  'complete_task',
  'fail_task',
])
export const requiredSharedInputs: Readonly<Record<string, readonly string[]>> = {
  post_message: ['to', 'idempotencyKey'],
  reply: ['idempotencyKey'],
  create_task: ['channel', 'text', 'expectedResult', 'assignTo', 'idempotencyKey'],
  block_task: ['epoch', 'consequence'],
  complete_task: ['epoch', 'result'],
  fail_task: ['epoch'],
  renew_task: ['epoch'],
  release_task: ['epoch'],
}

export function spaceTools(caller: Pick<Caller, 'canWrite' | 'space'>) {
  return [
    ...sharedReads,
    ...(caller.canWrite ? [...sharedWrites].filter((name) => name !== 'create_task' || caller.space?.side === 'client') : []),
  ]
}

export function checkSpaceTool(caller: Caller, name: string, input: Record<string, unknown>) {
  if (!caller.space) return
  if (!spaceTools(caller).includes(name)) {
    throw new ToolError(
      'forbidden',
      'This action is outside the connection. Sensitive decisions require the designated person in T-Board. See whoami.',
    )
  }
  const missing = requiredSharedInputs[name]?.filter((field) => (field === 'epoch' ? typeof input.epoch !== 'number' : !input[field]))
  if (missing?.length)
    throw new ToolError(
      'invalid_request',
      `For this shared space, include ${missing.join(', ')} in ${name}. Check whoami and list_people for the available recipients.`,
    )
}

export function spaceInfo(caller: Caller) {
  const { space } = caller
  if (!space) return { space: { name: 'Interno', side: 'team' } }
  return {
    space: {
      name: space.name,
      side: publicSide(space.side),
      channel: space.path,
      channelName: 'Richieste',
      purpose: space.purpose,
      tools: spaceTools(caller),
      limits:
        'Only this space. One agent name per connection. Include an idempotencyKey on every post, reply or assignment. Choose a writable recipient via list_people. Tasks require an expectedResult. For sensitive decisions use block_task with epoch, reason and consequence. Only a designated human can answer in T-Board. No external actions, agent delegation chains or scheduling.',
    },
  }
}

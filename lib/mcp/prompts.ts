import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { messageIdSchema } from '@/lib/inputs'

import { handoffBrief, inspectTaskBrief, inspectWorkBrief } from './briefs'
import { AGENT_NAME_PATTERN } from './identity-name'

const agent = z.string().regex(AGENT_NAME_PATTERN).optional().describe('Stable agent name for this connection.')
const id = messageIdSchema.describe('Task or message ID in T-Board.')

const prompt = (text: string) => ({ messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }] })

export const registerPrompts = (server: McpServer) => {
  server.registerPrompt(
    'my_work',
    {
      title: 'Il mio lavoro',
      description: 'Read-only triage of your leases, decisions, ready tasks and inbox with links to the threads.',
      argsSchema: z.object({ as: agent }),
    },
    ({ as }) => prompt(inspectWorkBrief(as))
  )

  server.registerPrompt(
    'inspect_task',
    {
      title: 'Contesto di un task',
      description: 'Recover a single handoff and predecessor outcomes without taking the task.',
      argsSchema: z.object({ id, as: agent }),
    },
    (args) => prompt(inspectTaskBrief(args.id, args.as))
  )

  server.registerPrompt(
    'prepare_handoff',
    {
      title: 'Piano dalla conversazione',
      description: 'Draft a handoff for this conversation using only eligible recipients. No changes until requested.',
      argsSchema: z.object({ id, as: agent }),
    },
    (args) => prompt(handoffBrief(args.id, args.as))
  )
}

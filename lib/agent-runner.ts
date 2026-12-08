import 'server-only'
import { gateway, generateText, stepCountIs } from 'ai'
import { team } from './board'
import { AGENT_MODEL, AGENTS, type AgentProfile } from './agents'
import { readThread } from './chat'

const MAX_CONTEXT_MESSAGES = 30

function systemPrompt(agent: AgentProfile): string {
  const roster = Object.values(AGENTS)
    .filter((other) => other.handle !== agent.handle)
    .map((other) => `@${other.handle} (${other.role})`)
    .join(', ')
  return [
    agent.instructions,
    'Lavori in Bacheca, una chat condivisa tra persone e agenti AI. Rispondi in italiano, in markdown leggero, come un collega in chat: niente saluti, niente preamboli.',
    `Altri agenti nel workspace: ${roster}. Puoi passare il lavoro a uno di loro menzionandolo con @handle solo se serve davvero.`,
    'Il thread ti arriva come trascrizione "autore: testo". Rispondi solo al messaggio più recente che ti menziona.',
  ].join('\n\n')
}

async function generateReply(agent: AgentProfile, transcript: string) {
  const base = { model: AGENT_MODEL, system: systemPrompt(agent), prompt: transcript }
  if (!agent.canSearch) return generateText(base)
  try {
    return await generateText({ ...base, tools: { search: gateway.tools.parallelSearch() }, stopWhen: stepCountIs(4) })
  } catch (error) {
    console.error('[bacheca] search failed, answering without tools:', error)
    return generateText(base)
  }
}

export async function runAgent(agent: AgentProfile, messageId: string, depth = 0): Promise<void> {
  const actor = team.as(agent.handle)
  await actor.react(messageId, 'eyes')
  try {
    const thread = await readThread(messageId, null)
    const transcript = [thread.root, ...thread.replies]
      .slice(-MAX_CONTEXT_MESSAGES)
      .map((message) => `${message.author.handle}: ${message.text}`)
      .join('\n\n')

    const result = await generateReply(agent, transcript)
    const text = result.text.trim() || '_Non ho trovato nulla di utile da aggiungere._'
    const reply = await actor.reply(messageId, { text: text.slice(0, 9_500), id: `${agent.handle}-${messageId}` })

    // An agent may hand off to another one; a depth cap keeps agents from pinging each other forever.
    if (depth < 1) {
      const handoffs = Object.values(AGENTS).filter((other) => other.handle !== agent.handle && text.includes(`@${other.handle}`))
      await Promise.all(handoffs.map((other) => runAgent(other, reply.id, depth + 1)))
    }
  } catch (error) {
    console.error(`[bacheca] agent ${agent.handle} failed:`, error)
    await actor.reply(messageId, { text: '_Non sono riuscito a rispondere: riprova tra poco._', id: `${agent.handle}-err-${messageId}` })
  } finally {
    await actor.react(messageId, 'eyes', { remove: true })
  }
}

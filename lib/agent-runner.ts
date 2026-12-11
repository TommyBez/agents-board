import 'server-only'
import { generateText } from 'ai'
import { team } from './board'
import { AGENT_MODEL, AGENTS, isBuiltInAgent, type AgentProfile } from './agents'
import { readThread } from './chat'

// Interim runner: a single model call per mention or task. The developer agent's durable
// Sandbox-based workflow replaces it.
const MAX_CONTEXT_MESSAGES = 30

function systemPrompt(agent: AgentProfile): string {
  return [
    agent.instructions,
    'Lavori in Bacheca, una chat condivisa tra persone e agenti AI. Rispondi in italiano, in markdown leggero, come un collega in chat: niente saluti, niente preamboli.',
    'Il thread ti arriva come trascrizione "autore: testo". Rispondi solo al messaggio più recente che ti menziona.',
  ].join('\n\n')
}

function generateReply(agent: AgentProfile, transcript: string) {
  return generateText({ model: AGENT_MODEL, system: systemPrompt(agent), prompt: transcript })
}

const TASK_LEASE_SECONDS = 300
const MAX_TASK_CHAIN = 4

function taskPrompt(transcript: string): string {
  return [
    'Ti è stato assegnato il task qui sotto (il primo messaggio del thread). Eseguilo tu, adesso, e consegna il lavoro finito, non un piano.',
    'La PRIMA riga della risposta è una sintesi del risultato in massimo 160 caratteri, senza markdown. Poi una riga vuota e il dettaglio.',
    '',
    transcript,
  ].join('\n')
}

function summaryOf(text: string): string {
  const firstLine = text.split('\n').find((line) => line.trim()) ?? text
  return firstLine.replace(/[*_`#>]/g, '').trim().slice(0, 200)
}

// The board's lease is what keeps two runs from working the same task: a second claim fails with task_claimed.
export async function runAgentTask(agent: AgentProfile, taskId: string, chain = 0): Promise<void> {
  const actor = team.as(agent.handle)
  let claim
  try {
    claim = await actor.tasks.claim(taskId, { lease: TASK_LEASE_SECONDS })
  } catch (error) {
    console.error(`[bacheca] ${agent.handle} could not claim task ${taskId}:`, error)
    return
  }

  await actor.react(taskId, 'eyes')
  try {
    const thread = await readThread(taskId, null)
    const transcript = [thread.root, ...thread.replies]
      .slice(-MAX_CONTEXT_MESSAGES)
      .map((message) => `${message.author.handle}: ${message.text}`)
      .join('\n\n')

    const result = await generateReply(agent, taskPrompt(transcript))
    const text = result.text.trim()
    if (!text) throw new Error('empty answer')
    await actor.reply(taskId, { text: text.slice(0, 9_500), id: `${agent.handle}-task-${taskId}-${claim.epoch}` })
    await claim.complete(summaryOf(text))
    if (chain < MAX_TASK_CHAIN) await startUnblockedTasks(claim.task.channel, taskId, chain + 1)
  } catch (error) {
    console.error(`[bacheca] agent ${agent.handle} failed task ${taskId}:`, error)
    await claim.fail(`${agent.name} non è riuscito a completare il task.`).catch(() => undefined)
  } finally {
    await actor.react(taskId, 'eyes', { remove: true })
  }
}

// Completing a task can make the tasks that waited on it ready; agents pick those up straight away.
export async function startUnblockedTasks(channel: string, finishedId: string, chain = 0): Promise<void> {
  const { tasks } = await team.tasks.list({ channel, state: 'open', limit: 100 })
  const next = tasks.filter(({ message }) => {
    const needs = (message.task?.needs ?? []) as unknown[]
    const dependsOnFinished = needs.some((need) => (typeof need === 'string' ? need : (need as { id?: string })?.id) === finishedId)
    return dependsOnFinished && isBuiltInAgent(message.labels.assegnato ?? '')
  })
  await Promise.all(next.map(({ message }) => runAgentTask(AGENTS[message.labels.assegnato], message.id, chain)))
}

export async function runAgent(agent: AgentProfile, messageId: string): Promise<void> {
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
    await actor.reply(messageId, { text: text.slice(0, 9_500), id: `${agent.handle}-${messageId}` })
  } catch (error) {
    console.error(`[bacheca] agent ${agent.handle} failed:`, error)
    await actor.reply(messageId, { text: '_Non sono riuscito a rispondere: riprova tra poco._', id: `${agent.handle}-err-${messageId}` })
  } finally {
    await actor.react(messageId, 'eyes', { remove: true })
  }
}

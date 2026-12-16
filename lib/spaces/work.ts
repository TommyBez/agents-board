import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { handleOf } from '@/lib/board/actors'
import { MAX_TEXT } from '@/lib/board/limits'
import { mentionsProfile } from '@/lib/board/mention-text'
import { readableRoot } from '@/lib/board/threads'
import { threadPath } from '@/lib/channels/routes'
import { db, pool } from '@/lib/db'
import { member, spaceDiscussion } from '@/lib/db/schema'
import { CLIENT_ID_PATTERN, idempotentMessageId } from '@/lib/inputs'
import { sendMessage } from '@/lib/messages/actions'
import { fileProblem } from '@/lib/messages/attachments'
import { assignTask, cancelTask, claimTask, completeTask, failTask, releaseTask, renewTask, retryTask, taskRootOf } from '@/lib/tasks/commands'
import { createTask, promoteThread } from '@/lib/tasks/creation'
import { fieldLabels, validFields } from '@/lib/tasks/labels'
import { MAX_LEASE_SECONDS } from '@/lib/tasks/limits'
import type { HumanActor } from './actor'
import { requestDecision, withdrawDecisions } from './decisions'
import { sharedText } from './directory'
import { planReminder } from './reminders'
import { assignmentText, sharedThreadPath, SpaceError } from './model'

export interface PostInput {
  type: 'post' | 'reply' | 'assign' | 'internal'
  key: string
  text: string
  to?: string
  thread?: string
  expected?: string
  project?: string
  due?: string
  internalChannel?: string
  files: File[]
}

const stale = 'La conversazione è cambiata. Aggiorna e verifica di nuovo.'

export async function dismissWelcome(actor: HumanActor) {
  await db
    .update(member)
    .set({ welcomedAt: sql`now()` })
    .where(and(eq(member.userId, actor.person.userId), eq(member.organizationId, actor.space.id)))
}

export async function postToSpace(actor: HumanActor, input: PostInput) {
  const { space, person, board } = actor
  const path = space.path
  if (!CLIENT_ID_PATTERN.test(input.key) || !['post', 'reply', 'assign', 'internal'].includes(input.type))
    throw new SpaceError('Richiesta non valida.')
  const files = input.files
  const text = input.text.trim()
  const problem = fileProblem(files)
  if (problem) throw new SpaceError(problem)
  if (!text || text.length > MAX_TEXT) throw new SpaceError('Controlla la lunghezza del testo.')
  const root = input.thread ? await readableRoot(input.thread, await actor.live()) : null
  if (input.type === 'reply' || input.type === 'internal') {
    if (!root || root.channel !== path) throw new SpaceError(stale)
  } else if (input.thread || !input.to) throw new SpaceError('Scegli un destinatario.')
  const key = idempotentMessageId(`${space.id}:${person.userId}:${input.type}:${root?.id || ''}`, input.key)
  if (input.type === 'internal' && root) {
    const channel = input.internalChannel
    if (space.side !== 'studio' || !channel || files.length || mentionsProfile(text, 'dev'))
      throw new SpaceError('Scegli un canale interno per scrivere il tuo messaggio.')
    await actor.live()
    const result = await sendMessage({ channel, text, clientId: key, noSync: true })
    if (!result.ok || !result.id) throw new SpaceError(result.ok ? 'Invio da verificare.' : result.error)
    await db
      .insert(spaceDiscussion)
      .values({ internalId: result.id, organizationId: space.id, threadId: root.id, createdBy: person.userId })
      .onConflictDoNothing()
    return threadPath(channel, result.id)
  }
  const id = 'space-' + key
  const upload = async () => (files.length ? Promise.all(files.map((file) => board.upload({ name: file.name, data: file }))) : undefined)
  let thread: string
  if (input.type === 'assign') {
    const fields = { project: input.project?.trim() ?? '', due: input.due ?? '', priority: 'normal' as const }
    if (!validFields(fields)) throw new SpaceError('Controlla il progetto e la scadenza.')
    const work = await createTask(actor, path, {
      id,
      needs: [],
      noSync: true,
      assignee: input.to!,
      labels: fieldLabels(fields),
      attachments: upload,
      text: assignmentText(text, input.expected ?? ''),
    })
    thread = work.task.id
  } else {
    const body = await sharedText(space, text, input.to)
    const attachments = await upload()
    await actor.live()
    const contents = { id, text: body, attachments, noSync: true }
    const message = root ? await board.reply(root.id, contents) : await board.post(path, contents)
    thread = root?.id ?? message.id
  }
  await dismissWelcome(actor)
  return sharedThreadPath(path, thread)
}

export async function discussionSource(internalId: string, userId: string) {
  const { rows } = await pool.query<{ path: string; name: string; thread: string }>(
    `select o.slug as path,o.name,d."threadId" as thread from space_discussion d
    join organization o on o.id=d."organizationId" and o.status='active'
    join member m on m."organizationId"=o.id and m.side='studio' and m."userId"=$2
    where d."internalId"=$1`,
    [internalId, userId],
  )
  const source = rows[0]
  return source ? { name: source.name, href: sharedThreadPath(source.path, source.thread) + '&risposta=1' } : undefined
}

export async function workOnRequest(
  actor: HumanActor,
  input: {
    task: string
    action: string
    epoch: number
    note: string
    to: string
    side: string
    consequence: string
    version?: number
    expected?: string
  },
) {
  const { action, task, epoch, note, to } = input
  const original = await readableRoot(task, await actor.live())
  if (!original || original.channel !== actor.space.path || note.length > 500) throw new SpaceError(stale)
  if (action === 'promote') {
    if (original.task || original.revision !== epoch || handleOf(original) !== actor.profile || !to || !note || note.length > 240)
      throw new SpaceError(stale)
    const promoted = await promoteThread(actor, original, task, { needs: [], assignee: to, labels: { risultato: note } })
    if (!promoted.labeled) throw new SpaceError('Incarico creato. Verifica responsabile e risultato nel thread prima di continuare.')
    return 'Messaggio trasformato in incarico.'
  }
  const root = taskRootOf(original)
  if (root.task.epoch !== epoch) throw new SpaceError(stale)
  if (['complete', 'ask', 'cancel', 'fail', 'assign'].includes(action) && !note.trim())
    throw new SpaceError('Scrivi una breve motivazione o il risultato.')
  switch (action) {
    case 'claim':
      await claimTask(actor, root, MAX_LEASE_SECONDS)
      return 'L’incarico è tuo.'
    case 'renew':
      await renewTask(actor, root, MAX_LEASE_SECONDS, epoch)
      return 'Presa in carico rinnovata.'
    case 'release':
      await releaseTask(actor, root, epoch)
      return 'Rimesso in coda.'
    case 'complete':
      await completeTask(actor, root, note, epoch)
      return 'Risultato consegnato.'
    case 'fail':
      await failTask(actor, root, note, epoch)
      return 'Impedimento registrato.'
    case 'retry':
      await retryTask(actor, root)
      planReminder(actor.space, task)
      return 'Incarico di nuovo disponibile.'
    case 'cancel':
      await cancelTask(actor, root, note)
      await withdrawDecisions(actor.space.id, task)
      return 'Incarico annullato.'
    case 'assign': {
      if (!to) throw new SpaceError('Scegli chi deve occuparsene.')
      const text = await sharedText(actor.space, 'Cambio di responsabile · ' + note, to)
      const assignment = await assignTask(actor, root, to, input.expected || null)
      if (!assignment.mirrored) throw new SpaceError('Assegnazione registrata. Riapri la richiesta e controlla il destinatario.')
      planReminder(actor.space, task)
      await actor.board.reply(task, { text, noSync: true })
      return 'Responsabile aggiornato.'
    }
    case 'ask': {
      if (input.side !== 'studio' && input.side !== 'client') throw new SpaceError('Indica a chi spetta la decisione.')
      const request = await requestDecision(actor, root, {
        question: note,
        consequence: input.consequence,
        epoch,
        side: input.side,
        replaces: input.version,
      })
      if ('notificationConfirmed' in request) return 'Decisione richiesta. Avviso nel thread da verificare.'
      return request.decider
        ? 'Incarico sospeso fino alla decisione.'
        : 'Lavoro sospeso. Il gestore deve indicare un referente prima di riproporre la domanda.'
    }
    default:
      throw new SpaceError(stale)
  }
}

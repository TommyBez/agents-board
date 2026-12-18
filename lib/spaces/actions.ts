'use server'

import { revalidatePath } from 'next/cache'
import { redirect, RedirectType } from 'next/navigation'
import { z } from 'zod'
import { keepValues, type ActionResult } from '@/lib/action-result'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { clientIdSchema, messageIdSchema } from '@/lib/inputs'
import { runAction, type Gates } from '@/lib/run-action'
import { cancelTask, claimTask, completeTask, failTask, releaseTask, renewTask, retryTask } from '@/lib/tasks/commands'
import { MAX_LEASE_SECONDS } from '@/lib/tasks/limits'
import type { TaskRoot } from '@/lib/tasks/policy'
import { humanActor, type HumanActor } from './actor'
import { answerDecision, deliverDecision, requestDecision } from './decisions'
import { MAX_EXPECTED_LABEL } from './expected-result'
import { SIDES } from './identity'
import { acceptInvitation, inviteToSpace } from './invitations'
import { appointLead, changeStatus, createSpace, removeMember, revokeInvitation, setCanConnect, setConnection } from './manage'
import { SpaceError } from './model'
import { setReminders } from './reminders'
import { accessPath, onboardingPath, spacePath, SPACES } from './routes'
import { markSeen, MAX_REVISION } from './thread'
import { assignRequest, discussInternally, dismissWelcome, handOver, promoteRequest, replyToConversation, requestAt, startConversation } from './work'

type Done = { notice?: string } | void
type Gate = 'account' | 'onboarded'

function checked<Allowed extends Gate, Schema extends z.ZodType>(
  gate: Allowed,
  schema: Schema,
  input: unknown,
  operation: (me: Gates[Allowed], values: z.output<Schema>) => Promise<Done>,
): Promise<ActionResult> {
  return runAction<Allowed, ActionResult>(
    gate,
    async (me) => {
      const parsed = schema.safeParse(input, { error: () => 'Richiesta non valida.' })
      if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
      return { ok: true, ...(await operation(me, parsed.data)) }
    },
    'Operazione non confermata. Controlla lo stato e riprova.',
  )
}

function spaceAction<Allowed extends Gate, Schema extends z.ZodType>(
  gate: Allowed,
  schema: Schema,
  input: unknown,
  operation: (me: Gates[Allowed], values: z.output<Schema>) => Promise<Done>,
): Promise<ActionResult> {
  return checked(gate, schema, input, async (me, values) => {
    const done = await operation(me, values)
    revalidatePath(SPACES, 'layout')
    return done
  })
}

function arrive(path: string): never {
  revalidatePath(SPACES, 'layout')
  redirect(path)
}

function participantAction<Schema extends z.ZodType<{ space: string }>>(
  schema: Schema,
  input: unknown,
  operation: (actor: HumanActor, values: z.output<Schema>) => Promise<Done>,
): Promise<ActionResult> {
  return spaceAction('onboarded', schema, input, async (me, values) => operation(await humanActor(me, values.space), values))
}

function requestAction<Schema extends z.ZodType<RequestTarget>>(
  schema: Schema,
  input: unknown,
  operation: (actor: HumanActor, root: TaskRoot, values: z.output<Schema>) => Promise<Done>,
): Promise<ActionResult> {
  return participantAction(schema, input, async (actor, values) =>
    operation(actor, await requestAt(actor, values.task, values.epoch), values),
  )
}

function withFields(target: object, form: FormData) {
  return { ...Object.fromEntries(form), ...target }
}

const text = z.string().trim()
const recipient = text.min(1, 'Scegli un destinatario.')
const spaceSchema = z.object({ space: z.string() })
type SpaceTarget = z.infer<typeof spaceSchema>

const seenSchema = spaceSchema.extend({ thread: messageIdSchema, revision: z.string().min(1).max(MAX_REVISION) })

export async function markThreadSeen(input: z.infer<typeof seenSchema>): Promise<ActionResult> {
  return checked('onboarded', seenSchema, input, async (me, { space, thread, revision }) => {
    if (await markSeen(await humanActor(me, space), thread, revision)) revalidatePath(SPACES, 'layout')
  })
}

const acceptSchema = z.object({ invitation: z.string() })

export async function acceptInvite(input: z.infer<typeof acceptSchema>): Promise<ActionResult> {
  return checked('account', acceptSchema, input, async (me, { invitation }) => {
    const space = await acceptInvitation(me.userId, invitation)
    revalidatePath(SPACES, 'layout')
    redirect(me.onboarded ? spacePath(space) : onboardingPath(space), RedirectType.replace)
  })
}

const newSpaceSchema = z.object({ name: text, purpose: text, example: text, email: text })

export async function openSpaceDraft(form: FormData): Promise<ActionResult> {
  return keepValues(
    form,
    checked('onboarded', newSpaceSchema, withFields({}, form), async (me, { name, purpose, example, email }) =>
      arrive(accessPath(await createSpace(me, name, purpose, example, email))),
    ),
  )
}

const statusSchema = spaceSchema.extend({ status: z.enum(['active', 'paused', 'archived']) })
const STATUS_NOTICE = { active: 'Spazio attivo.', paused: 'Accessi sospesi.', archived: 'Spazio archiviato.' }

export async function setSpaceStatus(input: z.infer<typeof statusSchema>): Promise<ActionResult> {
  return spaceAction('onboarded', statusSchema, input, async ({ userId }, { space, status }) => {
    await changeStatus(userId, space, status)
    return { notice: STATUS_NOTICE[status] }
  })
}

const inviteSchema = spaceSchema.extend({ email: text, side: z.enum(SIDES), canConnect: z.boolean() })

export async function inviteParticipant(input: z.infer<typeof inviteSchema>): Promise<ActionResult> {
  return spaceAction('onboarded', inviteSchema, input, async ({ userId }, { space, email, side, canConnect }) => {
    const { ok } = await inviteToSpace(userId, space, email, side, canConnect)
    if (!ok) {
      revalidatePath(SPACES, 'layout')
      throw new SpaceError('Invito preparato. Invio non confermato, puoi riprovare dalla lista degli inviti.')
    }
    return { notice: `Invito inviato a ${email}.` }
  })
}

const revokeSchema = spaceSchema.extend({ invitation: z.string() })

export async function revokeInvite(input: z.infer<typeof revokeSchema>): Promise<ActionResult> {
  return spaceAction('onboarded', revokeSchema, input, async ({ userId }, { space, invitation }) => {
    await revokeInvitation(userId, space, invitation)
    return { notice: 'Invito revocato.' }
  })
}

const connectionSchema = spaceSchema.extend({ person: z.string(), client: z.string(), enabled: z.boolean() })

export async function setAgentConnection(input: z.infer<typeof connectionSchema>): Promise<ActionResult> {
  return spaceAction('onboarded', connectionSchema, input, async ({ userId }, { space, person, client, enabled }) => {
    await setConnection(userId, space, person, client, enabled)
    return { notice: enabled ? 'Collegamento abilitato.' : 'Accesso ritirato.' }
  })
}

const personSchema = spaceSchema.extend({ person: z.string() })
type PersonTarget = z.infer<typeof personSchema>

export async function appointContact(input: PersonTarget): Promise<ActionResult> {
  return spaceAction('onboarded', personSchema, input, async ({ userId }, { space, person }) => {
    await appointLead(userId, space, person)
    return { notice: 'Permessi aggiornati.' }
  })
}

const mayConnectSchema = personSchema.extend({ allowed: z.boolean() })

export async function setMayConnect(input: z.infer<typeof mayConnectSchema>): Promise<ActionResult> {
  return spaceAction('onboarded', mayConnectSchema, input, async ({ userId }, { space, person, allowed }) => {
    await setCanConnect(userId, space, person, allowed)
    return { notice: 'Permessi aggiornati.' }
  })
}

export async function removeParticipant(input: PersonTarget): Promise<ActionResult> {
  return spaceAction('onboarded', personSchema, input, async ({ userId }, { space, person }) => {
    await removeMember(userId, space, person)
    return { notice: 'Accessi ritirati. Controlla gli incarichi ancora aperti.' }
  })
}

export async function closeWelcome(input: SpaceTarget): Promise<ActionResult> {
  return participantAction(spaceSchema, input, dismissWelcome)
}

const remindersSchema = spaceSchema.extend({ enabled: z.boolean() })

export async function setEmailReminders(input: z.infer<typeof remindersSchema>): Promise<ActionResult> {
  return participantAction(remindersSchema, input, async (actor, { enabled }) => {
    await setReminders(actor, enabled)
    return { notice: 'Preferenze aggiornate.' }
  })
}

const writtenSchema = spaceSchema.extend({ clientId: clientIdSchema, text })
const postSchema = writtenSchema.extend({ files: z.array(z.instanceof(File)) })

const messageSchema = postSchema.extend({ to: recipient })

export async function writeMessage(input: z.infer<typeof messageSchema>): Promise<ActionResult> {
  return participantAction(messageSchema, input, async (actor, values) => arrive(await startConversation(actor, values)))
}

const assignmentSchema = postSchema.extend({ to: recipient, expected: text, project: text, due: text })

export async function writeAssignment(input: z.infer<typeof assignmentSchema>): Promise<ActionResult> {
  return participantAction(assignmentSchema, input, async (actor, values) => arrive(await assignRequest(actor, values)))
}

const replySchema = postSchema.extend({ thread: messageIdSchema, to: text.optional() })

export async function writeReply(input: z.infer<typeof replySchema>): Promise<ActionResult> {
  return participantAction(replySchema, input, async (actor, values) => arrive(await replyToConversation(actor, values)))
}

const internalSchema = writtenSchema.extend({
  thread: messageIdSchema,
  channel: text.min(1, 'Scegli un canale interno per scrivere il tuo messaggio.'),
})

export async function writeInternally(input: z.infer<typeof internalSchema>): Promise<ActionResult> {
  return participantAction(internalSchema, input, async (actor, values) => arrive(await discussInternally(actor, values)))
}

const originalSchema = spaceSchema.extend({ message: messageIdSchema, revision: z.number() })
const promotionSchema = originalSchema.extend({ to: recipient, expected: text.min(1).max(MAX_EXPECTED_LABEL) })

export async function turnIntoRequest(target: z.infer<typeof originalSchema>, form: FormData): Promise<ActionResult> {
  return keepValues(
    form,
    participantAction(promotionSchema, withFields(target, form), async (actor, values) => {
      await promoteRequest(actor, values)
      return { notice: 'Messaggio trasformato in incarico.' }
    }),
  )
}

const requestSchema = spaceSchema.extend({ task: messageIdSchema, epoch: z.number() })
type RequestTarget = z.infer<typeof requestSchema>

export async function takeRequest(input: RequestTarget): Promise<ActionResult> {
  return requestAction(requestSchema, input, async (actor, root) => {
    await claimTask(actor, root, MAX_LEASE_SECONDS)
    return { notice: 'L’incarico è tuo.' }
  })
}

export async function renewRequest(input: RequestTarget): Promise<ActionResult> {
  return requestAction(requestSchema, input, async (actor, root, { epoch }) => {
    await renewTask(actor, root, MAX_LEASE_SECONDS, epoch)
    return { notice: 'Presa in carico rinnovata.' }
  })
}

export async function releaseRequest(input: RequestTarget): Promise<ActionResult> {
  return requestAction(requestSchema, input, async (actor, root, { epoch }) => {
    await releaseTask(actor, root, epoch)
    return { notice: 'Rimesso in coda.' }
  })
}

export async function retryRequest(input: RequestTarget): Promise<ActionResult> {
  return requestAction(requestSchema, input, async (actor, root) => {
    await retryTask(actor, root)
    return { notice: 'Incarico di nuovo disponibile.' }
  })
}

const note = text
  .min(1, 'Scrivi una breve motivazione o il risultato.')
  .max(MAX_TASK_RESULT, `Il testo può avere fino a ${MAX_TASK_RESULT} caratteri.`)
const noteSchema = requestSchema.extend({ note })

export async function deliverResult(target: RequestTarget, form: FormData): Promise<ActionResult> {
  return keepValues(
    form,
    requestAction(noteSchema, withFields(target, form), async (actor, root, { note, epoch }) => {
      await completeTask(actor, root, note, epoch)
      return { notice: 'Risultato consegnato.' }
    }),
  )
}

export async function reportObstacle(target: RequestTarget, form: FormData): Promise<ActionResult> {
  return keepValues(
    form,
    requestAction(noteSchema, withFields(target, form), async (actor, root, { note, epoch }) => {
      await failTask(actor, root, note, epoch)
      return { notice: 'Impedimento registrato.' }
    }),
  )
}

export async function cancelRequest(target: RequestTarget, form: FormData): Promise<ActionResult> {
  return keepValues(
    form,
    requestAction(noteSchema, withFields(target, form), async (actor, root, { note }) => {
      await cancelTask(actor, root, note)
      return { notice: 'Incarico annullato.' }
    }),
  )
}

const assignedSchema = requestSchema.extend({ expected: z.string().nullable() })
const handOverSchema = assignedSchema.extend({ note, to: text.min(1, 'Scegli chi deve occuparsene.') })

export async function reassignRequest(target: z.infer<typeof assignedSchema>, form: FormData): Promise<ActionResult> {
  return keepValues(
    form,
    requestAction(handOverSchema, withFields(target, form), async (actor, root, { note: reason, to, expected }) => {
      await handOver(actor, root, { to, reason, expected })
      return { notice: 'Responsabile aggiornato.' }
    }),
  )
}

const proposalSchema = requestSchema.extend({ replaces: z.number().optional() })
const questionSchema = proposalSchema.extend({
  question: text,
  consequence: text,
  side: z.enum(SIDES, 'Indica a chi spetta la decisione.'),
})

export async function askDecision(target: z.infer<typeof proposalSchema>, form: FormData): Promise<ActionResult> {
  return keepValues(
    form,
    requestAction(questionSchema, withFields(target, form), async (actor, root, values) => {
      const { decision, notified } = await requestDecision(actor, root, values)
      if (!notified) return { notice: 'Decisione richiesta. Avviso nel thread da verificare.' }
      return {
        notice: decision.handle
          ? 'Incarico sospeso fino alla decisione.'
          : 'Lavoro sospeso. Il gestore deve indicare un referente prima di riproporre la domanda.',
      }
    }),
  )
}

const DECISION_NOTICE = {
  revision: 'Modifiche richieste. L’incarico resta fermo.',
  resumed: 'Risposta registrata. L’incarico può ripartire.',
  answered: 'Decisione registrata · ripresa in attesa',
  superseded: 'Il contenuto è cambiato. Serve una nuova decisione.',
}

const decisionSchema = spaceSchema.extend({ decision: z.string() })
const versionSchema = decisionSchema.extend({ version: z.number() })
const answerSchema = versionSchema.extend({ choice: text, detail: text })

export async function sendDecision(target: z.infer<typeof versionSchema>, form: FormData): Promise<ActionResult> {
  return keepValues(
    form,
    participantAction(answerSchema, withFields(target, form), async (actor, { decision, version, choice, detail }) => ({
      notice: DECISION_NOTICE[await answerDecision(actor, decision, version, choice, detail)],
    })),
  )
}

export async function retryDecisionDelivery(input: z.infer<typeof decisionSchema>): Promise<ActionResult> {
  return participantAction(decisionSchema, input, async (actor, { decision }) => ({
    notice: DECISION_NOTICE[await deliverDecision(actor, decision)],
  }))
}

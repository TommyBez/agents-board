'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import type { ActionResult } from '@/lib/action-result'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { clientIdSchema, messageIdSchema } from '@/lib/inputs'
import { runAction } from '@/lib/run-action'
import type { Gates } from '@/lib/run-action'
import type { SessionMember } from '@/lib/session'
import { cancelTask, claimTask, completeTask, failTask, releaseTask, renewTask, retryTask } from '@/lib/tasks/commands'
import type { TaskRoot } from '@/lib/tasks/policy'
import { UserError } from '@/lib/user-error'

import { humanActor } from './actor'
import type { HumanActor } from './actor'
import { answerDecision, deliverDecision, requestDecision } from './decisions'
import { MAX_EXPECTED_LABEL } from './expected-result'
import { SIDES } from './identity'
import { acceptInvitation, inviteToSpace } from './invitations'
import { appointLead, changeStatus, createSpace, removeMember, revokeInvitation, setCanConnect, setConnection } from './manage'
import { accessPath, onboardingPath, spacePath, SPACES } from './routes'
import { markSeen, MAX_REVISION } from './thread'
import {
  assignRequest,
  discussInternally,
  handOver,
  promoteRequest,
  replyToConversation,
  requestAt,
  setPreferences,
  startConversation,
} from './work'

interface Done {
  notice?: string
}

const checked = async <Allowed extends keyof Gates, Values>(
  gate: Allowed,
  schema: z.ZodType<Values>,
  input: unknown,
  operation: (me: Gates[Allowed], values: Values) => Promise<Done>
): Promise<ActionResult> =>
  await runAction<Allowed, ActionResult>(
    gate,
    async (me) => {
      const parsed = schema.safeParse(input, { error: () => 'Richiesta non valida.' })
      return parsed.success ? { ok: true, ...(await operation(me, parsed.data)) } : { ok: false, error: parsed.error.issues[0].message }
    },
    'Operazione non confermata. Controlla lo stato e riprova.'
  )

const spaceAction = async <Values>(
  schema: z.ZodType<Values>,
  input: unknown,
  operation: (me: SessionMember, values: Values) => Promise<Done>
) =>
  await checked('onboarded', schema, input, async (me, values) => {
    const done = await operation(me, values)
    revalidatePath(SPACES, 'layout')
    return done
  })

const arrive: (path: string, type?: 'replace') => never = (path, type) => {
  revalidatePath(SPACES, 'layout')
  redirect(path, type)
}

const participantAction = async <Values extends { space: string }>(
  schema: z.ZodType<Values>,
  input: unknown,
  operation: (actor: HumanActor, values: Values) => Promise<Done>
) => await spaceAction(schema, input, async (me, values) => await operation(await humanActor(me, values.space), values))

const requestAction = async <Values extends RequestTarget>(
  schema: z.ZodType<Values>,
  input: unknown,
  operation: (actor: HumanActor, root: TaskRoot, values: Values) => Promise<Done>
) =>
  await participantAction(
    schema,
    input,
    async (actor, values) => await operation(actor, await requestAt(actor, values.task, values.epoch), values)
  )

const withFields = (target: object, form: FormData) => ({ ...Object.fromEntries(form), ...target })

const text = z.string().trim()
const recipient = text.min(1, 'Scegli un destinatario.')
const spaceSchema = z.object({ space: z.string() })

const seenSchema = spaceSchema.extend({ thread: messageIdSchema, revision: z.string().min(1).max(MAX_REVISION) })

export const markThreadSeen = async (input: z.infer<typeof seenSchema>): Promise<ActionResult> =>
  await checked('onboarded', seenSchema, input, async (me, { space, thread, revision }) => {
    if (await markSeen(await humanActor(me, space), thread, revision)) {
      revalidatePath(SPACES, 'layout')
    }
    return {}
  })

const acceptSchema = z.object({ invitation: z.string() })

export const acceptInvite = async (input: z.infer<typeof acceptSchema>): Promise<ActionResult> =>
  await checked('account', acceptSchema, input, async (me, { invitation }) => {
    const space = await acceptInvitation(me.userId, invitation)
    arrive(me.onboarded ? spacePath(space) : onboardingPath(space), 'replace')
  })

const newSpaceSchema = z.object({ name: text, purpose: text, example: text, email: text })

export const openSpaceDraft = async (form: FormData): Promise<ActionResult> =>
  await spaceAction(newSpaceSchema, Object.fromEntries(form), async (me, draft) => arrive(accessPath(await createSpace(me, draft))))

const statusSchema = spaceSchema.extend({ status: z.enum(['active', 'paused', 'archived']) })
const STATUS_NOTICE = { active: 'Spazio attivo.', paused: 'Accessi sospesi.', archived: 'Spazio archiviato.' }

export const setSpaceStatus = async (input: z.infer<typeof statusSchema>): Promise<ActionResult> =>
  await spaceAction(statusSchema, input, async ({ userId }, { space, status }) => {
    await changeStatus(userId, space, status)
    return { notice: STATUS_NOTICE[status] }
  })

const inviteSchema = spaceSchema.extend({ email: text, side: z.enum(SIDES), canConnect: z.boolean() })

export const inviteParticipant = async (input: z.infer<typeof inviteSchema>): Promise<ActionResult> =>
  await spaceAction(inviteSchema, input, async ({ userId }, { space, email, side, canConnect }) => {
    const { ok } = await inviteToSpace(userId, space, email, side, canConnect)
    if (!ok) {
      revalidatePath(SPACES, 'layout')
      throw new UserError('Invito preparato. Invio non confermato, puoi riprovare dalla lista degli inviti.')
    }
    return { notice: `Invito inviato a ${email}.` }
  })

const revokeSchema = spaceSchema.extend({ invitation: z.string() })

export const revokeInvite = async (input: z.infer<typeof revokeSchema>): Promise<ActionResult> =>
  await spaceAction(revokeSchema, input, async ({ userId }, { space, invitation }) => {
    await revokeInvitation(userId, space, invitation)
    return { notice: 'Invito revocato.' }
  })

const connectionSchema = spaceSchema.extend({ person: z.string(), client: z.string(), enabled: z.boolean() })

export const setAgentConnection = async (input: z.infer<typeof connectionSchema>): Promise<ActionResult> =>
  await spaceAction(connectionSchema, input, async ({ userId }, { space, person, client, enabled }) => {
    await setConnection(userId, space, person, client, enabled)
    return { notice: enabled ? 'Collegamento abilitato.' : 'Accesso ritirato.' }
  })

const personSchema = spaceSchema.extend({ person: z.string() })
type PersonTarget = z.infer<typeof personSchema>

export const appointContact = async (input: PersonTarget): Promise<ActionResult> =>
  await spaceAction(personSchema, input, async ({ userId }, { space, person }) => {
    await appointLead(userId, space, person)
    return { notice: 'Permessi aggiornati.' }
  })

const mayConnectSchema = personSchema.extend({ allowed: z.boolean() })

export const setMayConnect = async (input: z.infer<typeof mayConnectSchema>): Promise<ActionResult> =>
  await spaceAction(mayConnectSchema, input, async ({ userId }, { space, person, allowed }) => {
    await setCanConnect(userId, space, person, allowed)
    return { notice: 'Permessi aggiornati.' }
  })

export const removeParticipant = async (input: PersonTarget): Promise<ActionResult> =>
  await spaceAction(personSchema, input, async ({ userId }, { space, person }) => {
    await removeMember(userId, space, person)
    return { notice: 'Accessi ritirati. Controlla gli incarichi ancora aperti.' }
  })

export const closeWelcome = async (input: z.infer<typeof spaceSchema>): Promise<ActionResult> =>
  await participantAction(spaceSchema, input, async (actor) => {
    await setPreferences(actor, { welcomedAt: new Date() })
    return {}
  })

const remindersSchema = spaceSchema.extend({ enabled: z.boolean() })

export const setEmailReminders = async (input: z.infer<typeof remindersSchema>): Promise<ActionResult> =>
  await participantAction(remindersSchema, input, async (actor, { enabled }) => {
    await setPreferences(actor, { reminders: enabled })
    return { notice: 'Preferenze aggiornate.' }
  })

const writtenSchema = spaceSchema.extend({ clientId: clientIdSchema, text })
const postSchema = writtenSchema.extend({ files: z.array(z.instanceof(File)) })

const messageSchema = postSchema.extend({ to: recipient })

export const writeMessage = async (input: z.infer<typeof messageSchema>): Promise<ActionResult> =>
  await participantAction(messageSchema, input, async (actor, values) => arrive(await startConversation(actor, values)))

const assignmentSchema = postSchema.extend({ to: recipient, expected: text, project: text, due: text })

export const writeAssignment = async (input: z.infer<typeof assignmentSchema>): Promise<ActionResult> =>
  await participantAction(assignmentSchema, input, async (actor, values) => arrive(await assignRequest(actor, values)))

const replySchema = postSchema.extend({ thread: messageIdSchema, to: text.optional() })

export const writeReply = async (input: z.infer<typeof replySchema>): Promise<ActionResult> =>
  await participantAction(replySchema, input, async (actor, values) => arrive(await replyToConversation(actor, values)))

const internalSchema = writtenSchema.extend({
  thread: messageIdSchema,
  channel: text.min(1, 'Scegli un canale interno per scrivere il tuo messaggio.'),
})

export const writeInternally = async (input: z.infer<typeof internalSchema>): Promise<ActionResult> =>
  await participantAction(internalSchema, input, async (actor, values) => arrive(await discussInternally(actor, values)))

const originalSchema = spaceSchema.extend({ message: messageIdSchema, revision: z.number() })
const promotionSchema = originalSchema.extend({ to: recipient, expected: text.min(1).max(MAX_EXPECTED_LABEL) })

export const turnIntoRequest = async (target: z.infer<typeof originalSchema>, form: FormData): Promise<ActionResult> =>
  await participantAction(promotionSchema, withFields(target, form), async (actor, values) => {
    await promoteRequest(actor, values)
    return { notice: 'Messaggio trasformato in incarico.' }
  })

const requestSchema = spaceSchema.extend({ task: messageIdSchema, epoch: z.number() })
type RequestTarget = z.infer<typeof requestSchema>

const STEPS = {
  take: { run: claimTask, notice: 'L’incarico è tuo.' },
  renew: { run: renewTask, notice: 'Presa in carico rinnovata.' },
  release: { run: releaseTask, notice: 'Rimesso in coda.' },
  retry: { run: retryTask, notice: 'Incarico di nuovo disponibile.' },
}
const stepSchema = requestSchema.extend({ step: z.enum(['take', 'renew', 'release', 'retry']) })

export const workOnRequest = async (input: z.infer<typeof stepSchema>): Promise<ActionResult> =>
  await requestAction(stepSchema, input, async (actor, root, { step }) => {
    const { run, notice } = STEPS[step]
    await run(actor, root)
    return { notice }
  })

const note = text
  .min(1, 'Scrivi una breve motivazione o il risultato.')
  .max(MAX_TASK_RESULT, `Il testo può avere fino a ${MAX_TASK_RESULT} caratteri.`)

const OUTCOMES = {
  deliver: { run: completeTask, notice: 'Risultato consegnato.' },
  fail: { run: failTask, notice: 'Impedimento registrato.' },
  cancel: { run: cancelTask, notice: 'Incarico annullato.' },
}
const outcomeSchema = requestSchema.extend({ outcome: z.enum(['deliver', 'fail', 'cancel']) })
const settlementSchema = outcomeSchema.extend({ note })

export const settleRequest = async (target: z.infer<typeof outcomeSchema>, form: FormData): Promise<ActionResult> =>
  await requestAction(settlementSchema, withFields(target, form), async (actor, root, { outcome, note: explanation }) => {
    const { run, notice } = OUTCOMES[outcome]
    await run(actor, root, explanation)
    return { notice }
  })

const assignedSchema = requestSchema.extend({ expected: z.string().nullable() })
const handOverSchema = assignedSchema.extend({ note, to: text.min(1, 'Scegli chi deve occuparsene.') })

export const reassignRequest = async (target: z.infer<typeof assignedSchema>, form: FormData): Promise<ActionResult> =>
  await requestAction(handOverSchema, withFields(target, form), async (actor, root, { note: reason, to, expected }) => {
    await handOver(actor, root, { to, reason, expected })
    return { notice: 'Responsabile aggiornato.' }
  })

const proposalSchema = requestSchema.extend({ replaces: z.number().optional() })
const questionSchema = proposalSchema.extend({
  question: text,
  consequence: text,
  side: z.enum(SIDES, 'Indica a chi spetta la decisione.'),
})

export const askDecision = async (target: z.infer<typeof proposalSchema>, form: FormData): Promise<ActionResult> =>
  await requestAction(questionSchema, withFields(target, form), async (actor, root, values) => {
    const { decision, notified } = await requestDecision(actor, root, values)
    const suspended =
      decision.handle === null
        ? 'Lavoro sospeso. Il gestore deve indicare un referente prima di riproporre la domanda.'
        : 'Incarico sospeso fino alla decisione.'
    return { notice: notified ? suspended : 'Decisione richiesta. Avviso nel thread da verificare.' }
  })

const DECISION_NOTICE = {
  revision: 'Modifiche richieste. L’incarico resta fermo.',
  resumed: 'Risposta registrata. L’incarico può ripartire.',
  answered: 'Decisione registrata · ripresa in attesa',
  superseded: 'Il contenuto è cambiato. Serve una nuova decisione.',
}

const decisionSchema = spaceSchema.extend({ decision: z.string() })
const versionSchema = decisionSchema.extend({ version: z.number() })
const answerSchema = versionSchema.extend({ choice: text, detail: text })

export const sendDecision = async (target: z.infer<typeof versionSchema>, form: FormData): Promise<ActionResult> =>
  await participantAction(answerSchema, withFields(target, form), async (actor, { decision, version, choice, detail }) => ({
    notice: DECISION_NOTICE[await answerDecision(actor, decision, version, choice, detail)],
  }))

export const retryDecisionDelivery = async (input: z.infer<typeof decisionSchema>): Promise<ActionResult> =>
  await participantAction(decisionSchema, input, async (actor, { decision }) => ({
    notice: DECISION_NOTICE[await deliverDecision(actor, decision)],
  }))

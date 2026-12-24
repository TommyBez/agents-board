'use server'

import { revalidatePath } from 'next/cache'
import { redirect, RedirectType } from 'next/navigation'
import { z } from 'zod'

import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { keepValues } from '@/lib/action-result'
import type { ActionResult } from '@/lib/action-result'
import { runAfterResponse } from '@/lib/after-response'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { ensureBoardActor } from '@/lib/bootstrap'
import { spaceEntry } from '@/lib/channels/routes'
import { followHome } from '@/lib/inbox/board'
import { clientIdSchema, messageIdSchema } from '@/lib/inputs'
import { runAction } from '@/lib/run-action'
import type { Gates } from '@/lib/run-action'
import { cancelTask, claimTask, completeTask, failTask, releaseTask, renewTask, retryTask } from '@/lib/tasks/commands'
import { MAX_LEASE_SECONDS } from '@/lib/tasks/limits'
import type { TaskRoot } from '@/lib/tasks/policy'

import { humanActor } from './actor'
import type { HumanActor } from './actor'
import { answerDecision, deliverDecision, requestDecision } from './decisions'
import { MAX_EXPECTED_LABEL } from './expected-result'
import { INTERNAL, SIDES } from './identity'
import { acceptInvitation, invitationDraft, resendInvitation, revokeInvitation, sendInvitation } from './invitations'
import type { InvitationDraft, SentInvitation } from './invitations'
import { appointLead, changeStatus, createSpace, removeMember, setCanConnect, setConnection } from './manage'
import { SpaceError } from './model'
import { setReminders } from './reminders'
import { accessPath, onboardingPath, SPACES } from './routes'
import { markSeen, MAX_REVISION } from './thread'
import {
  assignRequest,
  discussInternally,
  dismissWelcome,
  handOver,
  promoteRequest,
  replyToConversation,
  requestAt,
  startConversation,
} from './work'

interface Done {
  notice?: string
  warning?: string
}
type Gate = 'account' | 'onboarded'

const checked = async <Allowed extends Gate, Schema extends z.ZodType>(
  gate: Allowed,
  schema: Schema,
  input: unknown,
  operation: (me: Gates[Allowed], values: z.output<Schema>) => Promise<Done>
): Promise<ActionResult> =>
  await runAction<Allowed, ActionResult>(
    gate,
    async (me) => {
      const parsed = schema.safeParse(input, { error: () => 'Richiesta non valida.' })
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues[0].message }
      }
      return { ok: true, ...(await operation(me, parsed.data)) }
    },
    'Operazione non confermata. Controlla lo stato e riprova.'
  )

const spaceAction = async <Allowed extends Gate, Schema extends z.ZodType>(
  gate: Allowed,
  schema: Schema,
  input: unknown,
  operation: (me: Gates[Allowed], values: z.output<Schema>) => Promise<Done>
): Promise<ActionResult> =>
  await checked(gate, schema, input, async (me, values) => {
    const done = await operation(me, values)
    revalidatePath(SPACES, 'layout')
    return done
  })

const arrive: (path: string) => never = (path) => {
  revalidatePath(SPACES, 'layout')
  redirect(path)
}

const participantAction = async <Schema extends z.ZodType<{ space: string }>>(
  schema: Schema,
  input: unknown,
  operation: (actor: HumanActor, values: z.output<Schema>) => Promise<Done>
): Promise<ActionResult> =>
  await spaceAction('onboarded', schema, input, async (me, values) => await operation(await humanActor(me, values.space), values))

const requestAction = async <Schema extends z.ZodType<RequestTarget>>(
  schema: Schema,
  input: unknown,
  operation: (actor: HumanActor, root: TaskRoot, values: z.output<Schema>) => Promise<Done>
): Promise<ActionResult> =>
  await participantAction(
    schema,
    input,
    async (actor, values) => await operation(actor, await requestAt(actor, values.task, values.epoch), values)
  )

const withFields = (target: object, form: FormData) => ({ ...Object.fromEntries(form), ...target })

const text = z.string().trim()
const recipient = text.min(1, 'Scegli un destinatario.')
const spaceSchema = z.object({ space: z.string() })
type SpaceTarget = z.infer<typeof spaceSchema>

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
    const { space, joined } = await acceptInvitation(me.userId, invitation)
    if (me.onboarded && space === INTERNAL) {
      await ensureBoardActor(me.handle)
    }
    if (me.onboarded && joined) {
      runAfterResponse(followHome(me.handle, space))
    }
    revalidatePath(SPACES, 'layout')
    redirect(me.onboarded ? spaceEntry({ path: space }) : onboardingPath(space), RedirectType.replace)
  })

const newSpaceSchema = z.object({ name: text, purpose: text, example: text, email: text })

export const openSpaceDraft = async (form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    checked('onboarded', newSpaceSchema, withFields({}, form), async (me, { name, purpose, example, email }) =>
      arrive(accessPath(await createSpace(me, name, purpose, example, email)))
    )
  )

const statusSchema = spaceSchema.extend({ status: z.enum(['active', 'paused', 'archived']) })
const STATUS_NOTICE = { active: 'Spazio attivo.', paused: 'Accessi sospesi.', archived: 'Spazio archiviato.' }

export const setSpaceStatus = async (input: z.infer<typeof statusSchema>): Promise<ActionResult> =>
  await spaceAction('onboarded', statusSchema, input, async ({ userId, handle }, { space, status }) => {
    const { opened } = await changeStatus(userId, space, status)
    if (opened) {
      runAfterResponse(followHome(handle, space))
    }
    return { notice: STATUS_NOTICE[status] }
  })

const confirmSent = ({ delivered, email, space }: SentInvitation): Done => {
  revalidatePath(SPACES, 'layout')
  revalidatePath(ACCOUNT_PATHS.admin)
  if (!delivered) {
    throw new SpaceError(`Invito preparato. Invio non confermato, puoi riprovare da Accessi di ${space}.`)
  }
  return { notice: `Invito in ${space} inviato a ${email}.` }
}

export const inviteParticipant = async (input: InvitationDraft): Promise<ActionResult> =>
  await checked('onboarded', invitationDraft, input, async ({ userId }, draft) => confirmSent(await sendInvitation(userId, draft)))

const invitationSchema = spaceSchema.extend({ invitation: z.string() })
type InvitationTarget = z.infer<typeof invitationSchema>

export const resendInvite = async (input: InvitationTarget): Promise<ActionResult> =>
  await checked('onboarded', invitationSchema, input, async ({ userId }, { space, invitation }) =>
    confirmSent(await resendInvitation(userId, space, invitation))
  )

export const revokeInvite = async (input: InvitationTarget): Promise<ActionResult> =>
  await spaceAction('onboarded', invitationSchema, input, async ({ userId }, { space, invitation }) => {
    await revokeInvitation(userId, space, invitation)
    return { notice: 'Invito revocato.' }
  })

const unconfirmed = (confirmed: boolean, warning: string): Done => (confirmed ? {} : { warning })
const STILL_SCHEDULED = 'Accesso ritirato. Alcuni messaggi programmati potrebbero ancora partire.'

const connectionSchema = spaceSchema.extend({ person: z.string(), client: z.string(), enabled: z.boolean() })

export const setAgentConnection = async (input: z.infer<typeof connectionSchema>): Promise<ActionResult> =>
  await spaceAction('onboarded', connectionSchema, input, async ({ userId }, { space, person, client, enabled }) => {
    const confirmed = await setConnection(userId, space, person, client, enabled)
    return { notice: enabled ? 'Collegamento abilitato.' : 'Accesso ritirato.', ...unconfirmed(confirmed, STILL_SCHEDULED) }
  })

const personSchema = spaceSchema.extend({ person: z.string() })
type PersonTarget = z.infer<typeof personSchema>

export const appointContact = async (input: PersonTarget): Promise<ActionResult> =>
  await spaceAction('onboarded', personSchema, input, async ({ userId }, { space, person }) => {
    await appointLead(userId, space, person)
    return { notice: 'Permessi aggiornati.' }
  })

const mayConnectSchema = personSchema.extend({ allowed: z.boolean() })

export const setMayConnect = async (input: z.infer<typeof mayConnectSchema>): Promise<ActionResult> =>
  await spaceAction('onboarded', mayConnectSchema, input, async ({ userId }, { space, person, allowed }) => {
    const confirmed = await setCanConnect(userId, space, person, allowed)
    return { notice: 'Permessi aggiornati.', ...unconfirmed(confirmed, STILL_SCHEDULED) }
  })

export const removeParticipant = async (input: PersonTarget): Promise<ActionResult> =>
  await spaceAction('onboarded', personSchema, input, async ({ userId }, { space, person }) => {
    const confirmed = await removeMember(userId, space, person)
    return unconfirmed(confirmed, 'Accesso rimosso. Controlla i suoi task aperti: alcuni messaggi programmati potrebbero ancora partire.')
  })

export const closeWelcome = async (input: SpaceTarget): Promise<ActionResult> =>
  await participantAction(spaceSchema, input, async (actor) => {
    await dismissWelcome(actor)
    return {}
  })

const remindersSchema = spaceSchema.extend({ enabled: z.boolean() })

export const setEmailReminders = async (input: z.infer<typeof remindersSchema>): Promise<ActionResult> =>
  await participantAction(remindersSchema, input, async (actor, { enabled }) => {
    await setReminders(actor, enabled)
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
  await spaceAction('onboarded', internalSchema, input, async (me, values) =>
    arrive(await discussInternally(await humanActor(me, values.space), me, values))
  )

const originalSchema = spaceSchema.extend({ message: messageIdSchema, revision: z.number() })
const promotionSchema = originalSchema.extend({ to: recipient, expected: text.min(1).max(MAX_EXPECTED_LABEL) })

export const turnIntoRequest = async (target: z.infer<typeof originalSchema>, form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    participantAction(promotionSchema, withFields(target, form), async (actor, values) => {
      await promoteRequest(actor, values)
      return { notice: 'Messaggio trasformato in incarico.' }
    })
  )

const requestSchema = spaceSchema.extend({ task: messageIdSchema, epoch: z.number() })
type RequestTarget = z.infer<typeof requestSchema>

export const takeRequest = async (input: RequestTarget): Promise<ActionResult> =>
  await requestAction(requestSchema, input, async (actor, root) => {
    await claimTask(actor, root, MAX_LEASE_SECONDS)
    return { notice: 'L’incarico è tuo.' }
  })

export const renewRequest = async (input: RequestTarget): Promise<ActionResult> =>
  await requestAction(requestSchema, input, async (actor, root, { epoch }) => {
    await renewTask(actor, root, MAX_LEASE_SECONDS, epoch)
    return { notice: 'Presa in carico rinnovata.' }
  })

export const releaseRequest = async (input: RequestTarget): Promise<ActionResult> =>
  await requestAction(requestSchema, input, async (actor, root, { epoch }) => {
    await releaseTask(actor, root, epoch)
    return { notice: 'Rimesso in coda.' }
  })

export const retryRequest = async (input: RequestTarget): Promise<ActionResult> =>
  await requestAction(requestSchema, input, async (actor, root) => {
    await retryTask(actor, root)
    return { notice: 'Incarico di nuovo disponibile.' }
  })

const note = text
  .min(1, 'Scrivi una breve motivazione o il risultato.')
  .max(MAX_TASK_RESULT, `Il testo può avere fino a ${MAX_TASK_RESULT} caratteri.`)
const noteSchema = requestSchema.extend({ note })

export const deliverResult = async (target: RequestTarget, form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    requestAction(noteSchema, withFields(target, form), async (actor, root, { note: result, epoch }) => {
      await completeTask(actor, root, result, epoch)
      return { notice: 'Risultato consegnato.' }
    })
  )

export const reportObstacle = async (target: RequestTarget, form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    requestAction(noteSchema, withFields(target, form), async (actor, root, { note: reason, epoch }) => {
      await failTask(actor, root, reason, epoch)
      return { notice: 'Impedimento registrato.' }
    })
  )

export const cancelRequest = async (target: RequestTarget, form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    requestAction(noteSchema, withFields(target, form), async (actor, root, { note: reason }) => {
      await cancelTask(actor, root, reason)
      return { notice: 'Incarico annullato.' }
    })
  )

const assignedSchema = requestSchema.extend({ expected: z.string().nullable() })
const handOverSchema = assignedSchema.extend({ note, to: text.min(1, 'Scegli chi deve occuparsene.') })

export const reassignRequest = async (target: z.infer<typeof assignedSchema>, form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    requestAction(handOverSchema, withFields(target, form), async (actor, root, { note: reason, to, expected }) => {
      await handOver(actor, root, { to, reason, expected })
      return { notice: 'Responsabile aggiornato.' }
    })
  )

const proposalSchema = requestSchema.extend({ replaces: z.number().optional() })
const questionSchema = proposalSchema.extend({
  question: text,
  consequence: text,
  side: z.enum(SIDES, 'Indica a chi spetta la decisione.'),
})

export const askDecision = async (target: z.infer<typeof proposalSchema>, form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    requestAction(questionSchema, withFields(target, form), async (actor, root, values) => {
      const { decision, notified } = await requestDecision(actor, root, values)
      if (!notified) {
        return { notice: 'Decisione richiesta. Avviso nel thread da verificare.' }
      }
      return {
        notice:
          decision.handle === null
            ? 'Lavoro sospeso. Il gestore deve indicare un referente prima di riproporre la domanda.'
            : 'Incarico sospeso fino alla decisione.',
      }
    })
  )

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
  await keepValues(
    form,
    participantAction(answerSchema, withFields(target, form), async (actor, { decision, version, choice, detail }) => ({
      notice: DECISION_NOTICE[await answerDecision(actor, decision, version, choice, detail)],
    }))
  )

export const retryDecisionDelivery = async (input: z.infer<typeof decisionSchema>): Promise<ActionResult> =>
  await participantAction(decisionSchema, input, async (actor, { decision }) => ({
    notice: DECISION_NOTICE[await deliverDecision(actor, decision)],
  }))

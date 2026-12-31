'use server'

import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { redirect, RedirectType } from 'next/navigation'
import { z } from 'zod'

import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { keepValues } from '@/lib/action-result'
import type { ActionResult, FormValues } from '@/lib/action-result'
import { runAfterResponse } from '@/lib/after-response'
import { AGENT_LEVELS, INTERNAL_AGENTS } from '@/lib/agents'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { db } from '@/lib/db'
import { followHome } from '@/lib/inbox/board'
import { runAction, runInSpace } from '@/lib/run-action'
import type { Gates } from '@/lib/run-action'

import { managedSpace } from './access'
import { settleInternalAgents } from './departure'
import { setLevel } from './internal-agents'
import { acceptInvitation, invitationDraft, resendInvitation, revokeInvitation, sendInvitation } from './invitations'
import type { InvitationDraft, SentInvitation } from './invitations'
import { appointLead, changeStatus, createSpace, removeMember, setCanConnect, setConnection } from './manage'
import { dismissWelcome } from './membership'
import { SpaceError } from './model'
import type { SpaceOption } from './model'
import { setReminders } from './reminders'
import { accessPath, channelPath, onboardingPath, spaceEntry, SPACES } from './routes'
import { PREVIEW_COOKIE } from './session'

interface Done {
  notice?: string
  warning?: string
}
type Gate = keyof Gates

const unconfirmed = (confirmed: boolean, warning: string): Done => (confirmed ? {} : { warning })

const checked = async <Allowed extends Gate, Schema extends z.ZodType>(
  gate: Allowed,
  schema: Schema,
  input: unknown,
  operation: (me: Gates[Allowed], values: z.output<Schema>) => Promise<Done>
): Promise<ActionResult> =>
  await runAction<Allowed, ActionResult>(
    gate,
    async (me) => {
      const parsed = schema.safeParse(input, { error: () => 'Invalid request.' })
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues[0].message }
      }
      return { ok: true, ...(await operation(me, parsed.data)) }
    },
    'Action not confirmed. Check the status and try again.'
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

const withFields = (target: object, form: FormData) => ({ ...Object.fromEntries(form), ...target })

const text = z.string().trim()
const spaceSchema = z.object({ space: z.string() })
type SpaceTarget = z.infer<typeof spaceSchema>

const acceptSchema = z.object({ invitation: z.string() })

export const acceptInvite = async (input: z.infer<typeof acceptSchema>): Promise<ActionResult> =>
  await checked('account', acceptSchema, input, async (me, { invitation }) => {
    const { space, joined } = await acceptInvitation(me.userId, invitation)
    if (me.onboarded && joined) {
      runAfterResponse(followHome(me.handle, space))
    }
    revalidatePath(SPACES, 'layout')
    redirect(me.onboarded ? spaceEntry({ path: space }) : onboardingPath(space), RedirectType.replace)
  })

const newSpaceSchema = z.object({ name: text, purpose: text, draft: z.literal('1').optional() })
const activeSpaceSchema = z.object({ name: text, purpose: text })

export type SpaceCreationResult =
  | { ok: true; space: SpaceOption; notice?: string; warning?: string }
  | { ok: false; error: string; values?: FormValues }

export const createActiveSpace = async (form: FormData): Promise<SpaceCreationResult> =>
  await runAction<'onboarded', SpaceCreationResult>(
    'onboarded',
    async (me) => {
      const parsed = activeSpaceSchema.safeParse(withFields({}, form), { error: () => 'Invalid request.' })
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues[0].message }
      }
      const path = await createSpace(me, parsed.data.name, parsed.data.purpose)
      await changeStatus(me.userId, path, 'active')
      runAfterResponse(followHome(me.handle, path))
      const created = await managedSpace(db, me.userId, path)
      if (!created) {
        throw new SpaceError('Space not available.')
      }
      revalidatePath(SPACES, 'layout')
      revalidatePath(ACCOUNT_PATHS.admin)
      return {
        ok: true,
        space: { id: created.id, name: created.name, path: created.path, side: created.side },
        notice: `Space ${created.name} created.`,
      }
    },
    'Action not confirmed. Check the status and try again.'
  )

export const openSpaceDraft = async (form: FormData): Promise<ActionResult> =>
  await keepValues(
    form,
    checked('onboarded', newSpaceSchema, withFields({}, form), async (me, { name, purpose, draft }) => {
      const path = await createSpace(me, name, purpose)
      if (!draft) {
        await changeStatus(me.userId, path, 'active')
        runAfterResponse(followHome(me.handle, path))
      }
      return arrive(accessPath(path) + (draft ? '' : '?invite=1'))
    })
  )

const statusSchema = spaceSchema.extend({ status: z.enum(['active', 'paused', 'archived']) })
const STATUS_NOTICE = { active: 'Space active.', paused: 'Space suspended.', archived: 'Space archived.' }

export const setSpaceStatus = async (input: z.infer<typeof statusSchema>): Promise<ActionResult> =>
  await spaceAction('onboarded', statusSchema, input, async ({ userId, handle }, { space, status }) => {
    const { opened, silenced } = await changeStatus(userId, space, status)
    if (opened) {
      runAfterResponse(followHome(handle, space))
    }
    const notice = STATUS_NOTICE[status]
    return { notice, ...unconfirmed(silenced, `${notice} Some scheduled messages may still go out.`) }
  })

const confirmSent = ({ delivered, email, space }: SentInvitation): Done => {
  revalidatePath(SPACES, 'layout')
  revalidatePath(ACCOUNT_PATHS.admin)
  if (!delivered) {
    throw new SpaceError(`Invitation prepared. Sending not confirmed: you can try again from Access in ${space}.`)
  }
  return { notice: `Invitation to ${space} sent to ${email}.` }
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
    return { notice: 'Invitation revoked.' }
  })

const STILL_SCHEDULED = 'Access withdrawn. Some scheduled messages may still go out.'

const connectionSchema = spaceSchema.extend({ person: z.string(), client: z.string(), enabled: z.boolean() })

export const setAgentConnection = async (input: z.infer<typeof connectionSchema>): Promise<ActionResult> =>
  await spaceAction('onboarded', connectionSchema, input, async ({ userId }, { space, person, client, enabled }) => {
    const confirmed = await setConnection(userId, space, person, client, enabled)
    return { notice: enabled ? 'Connection enabled.' : 'Access withdrawn.', ...unconfirmed(confirmed, STILL_SCHEDULED) }
  })

const personSchema = spaceSchema.extend({ person: z.string() })
type PersonTarget = z.infer<typeof personSchema>

export const appointContact = async (input: PersonTarget): Promise<ActionResult> =>
  await spaceAction('onboarded', personSchema, input, async ({ userId }, { space, person }) => {
    await appointLead(userId, space, person)
    return { notice: 'Permissions updated.' }
  })

const mayConnectSchema = personSchema.extend({ allowed: z.boolean() })

export const setMayConnect = async (input: z.infer<typeof mayConnectSchema>): Promise<ActionResult> =>
  await spaceAction('onboarded', mayConnectSchema, input, async ({ userId }, { space, person, allowed }) => {
    const confirmed = await setCanConnect(userId, space, person, allowed)
    return { notice: 'Permissions updated.', ...unconfirmed(confirmed, STILL_SCHEDULED) }
  })

export const removeParticipant = async (input: PersonTarget): Promise<ActionResult> =>
  await spaceAction('onboarded', personSchema, input, async ({ userId }, { space, person }) => {
    const confirmed = await removeMember(userId, space, person)
    return unconfirmed(confirmed, 'Access removed. Check their open tasks: some scheduled messages may still go out.')
  })

const agentLevelSchema = spaceSchema.extend({
  agent: z.enum(INTERNAL_AGENTS.map(({ handle }) => handle)),
  level: z.enum(AGENT_LEVELS),
})

const STILL_ASSIGNED = 'Level updated. Check Dev’s open tasks: some may still be assigned.'

export const setAgentLevel = async (target: SpaceTarget & { agent: string }, form: FormData): Promise<ActionResult> =>
  await spaceAction('administrator', agentLevelSchema, withFields(target, form), async ({ userId }, { space: path, agent, level }) => {
    const space = await managedSpace(db, userId, path)
    if (!space) {
      throw new SpaceError('Space not available.')
    }
    await setLevel(db, space.id, agent, level)
    const confirmed = await settleInternalAgents(space)
    return confirmed ? { notice: 'Level updated.' } : { warning: STILL_ASSIGNED }
  })

export const startPreview = async ({ space }: SpaceTarget): Promise<ActionResult> =>
  await runInSpace(space, async ({ space: { path } }) => {
    const store = await cookies()
    store.set(PREVIEW_COOKIE, path, { httpOnly: true, sameSite: 'lax' })
    return arrive(channelPath(path, HOME_CHANNEL))
  })

export const endPreview = async ({ space }: SpaceTarget): Promise<ActionResult> =>
  await runInSpace(space, async ({ space: { path } }) => {
    const store = await cookies()
    store.delete(PREVIEW_COOKIE)
    return arrive(accessPath(path))
  })

export const closeWelcome = async ({ space }: SpaceTarget): Promise<ActionResult> =>
  await runInSpace(space, async ({ member, space: { id } }) => {
    await dismissWelcome(db, member.userId, id)
    revalidatePath(SPACES, 'layout')
    return { ok: true }
  })

export const setEmailReminders = async ({ space, enabled }: SpaceTarget & { enabled: boolean }): Promise<ActionResult> =>
  await runInSpace(space, async (session) => {
    await setReminders(session, enabled)
    revalidatePath(ACCOUNT_PATHS.profile)
    return { ok: true, notice: 'Preferences updated.' }
  })

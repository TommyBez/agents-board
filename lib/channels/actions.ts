'use server'

import { and, eq } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { isValidPersonHandle, normalizeHandle } from '@/lib/accounts/handles'
import { personId } from '@/lib/accounts/membership'
import type { ActionResult } from '@/lib/action-result'
import { team } from '@/lib/board'
import { cancelSchedules } from '@/lib/board/schedules'
import { db } from '@/lib/db'
import { archivedChannel, channelMember, privateChannel } from '@/lib/db/schema'
import { scheduleOwners } from '@/lib/external-agents'
import { memberAction, runAction } from '@/lib/run-action'
import type { SessionMember } from '@/lib/session'
import { isInternalMember } from '@/lib/spaces/access'
import { demand, UserError } from '@/lib/user-error'

import { openChannel } from './directory'
import { CHANNEL_PATTERN, HOME_CHANNEL, isInternalChannel, mayArchiveChannel, memberRemovalRefusal } from './policy'
import { channelPath, HOME_PATH, SCHEDULES_NOTICE_PATH } from './routes'
import { channelVisibility, INTERNAL_SCOPE } from './visibility'

const NOT_FOUND = 'Canale non trovato.'

const arrive = (path: string): never => {
  revalidatePath('/', 'layout')
  redirect(path)
}

const leave = (stopped: boolean): never => arrive(stopped ? HOME_PATH : SCHEDULES_NOTICE_PATH)

export const createChannel = async ({ name, isPrivate }: { name: string; isPrivate: boolean }): Promise<ActionResult> =>
  await memberAction(async (member) => {
    const path = name.trim().toLowerCase().replace(/^#/u, '')
    demand(CHANNEL_PATTERN.test(path), 'Usa lettere minuscole, numeri e trattini.')
    const result = await openChannel(team.as(member.handle), path, member.userId, isPrivate)
    demand(result !== 'archived', 'Questo nome è di un canale archiviato.')
    demand(result !== 'taken', isPrivate ? 'Esiste già un canale con questo nome.' : 'Questo nome è già in uso.')
    return arrive(channelPath(path))
  })

interface MemberInput {
  channel: string
  handle: string
}

const changeMembership = async (
  input: MemberInput,
  change: (member: SessionMember, targetId: string, handle: string) => Promise<ActionResult>
): Promise<ActionResult> =>
  await memberAction(async (member) => {
    demand(
      CHANNEL_PATTERN.test(input.channel) && (await channelVisibility(db, input.channel, member.userId, INTERNAL_SCOPE)) === 'private',
      NOT_FOUND
    )
    const handle = normalizeHandle(input.handle)
    demand(isValidPersonHandle(handle), 'Handle non valido.')
    const targetId = await personId(handle)
    demand(targetId !== null && (await isInternalMember(db, targetId)), `Nessuna persona con handle ${handle}.`)
    return await change(member, targetId, handle)
  })

export const addChannelMember = async (input: MemberInput): Promise<ActionResult> =>
  await changeMembership(input, async (_, userId, handle) => {
    const inserted = await db
      .insert(channelMember)
      .values({ path: input.channel, userId })
      .onConflictDoNothing()
      .returning({ userId: channelMember.userId })
    demand(inserted.length > 0, `${handle} è già nel canale.`)
    return { ok: true }
  })

export const removeChannelMember = async (input: MemberInput): Promise<ActionResult> =>
  await changeMembership(input, async (member, userId) => {
    const owners = db.select({ owner: privateChannel.ownerUserId }).from(privateChannel)
    const [channel] = await owners.where(eq(privateChannel.path, input.channel))
    demand(channel !== undefined, NOT_FOUND)
    const refusal = memberRemovalRefusal(channel.owner, member.userId, userId)
    if (refusal !== null) {
      throw new UserError(refusal)
    }
    await db.delete(channelMember).where(and(eq(channelMember.path, input.channel), eq(channelMember.userId, userId)))
    const stopped = await stopSchedules(input.channel, userId)
    if (member.userId === userId) {
      return leave(stopped)
    }
    return stopped ? { ok: true } : { ok: true, warning: 'Accesso rimosso. Alcuni messaggi programmati potrebbero ancora partire.' }
  })

const stopSchedules = async (channel: string, userId?: string): Promise<boolean> => {
  try {
    await cancelSchedules({ channel, profiles: userId === undefined ? undefined : await scheduleOwners(userId) })
    return true
  } catch (error) {
    console.error('[t-board] channel schedule cancellation failed:', error)
    return false
  }
}

export const archiveChannel = async ({ channel }: { channel: string }): Promise<ActionResult> =>
  await runAction('administrator', async (administrator) => {
    demand(mayArchiveChannel(administrator, channel), `#${HOME_CHANNEL} non si può archiviare.`)
    demand(isInternalChannel(channel), NOT_FOUND)
    await db.insert(archivedChannel).values({ path: channel, archivedBy: administrator.userId }).onConflictDoNothing()
    return leave(await stopSchedules(channel))
  })

export const restoreChannel = async ({ channel }: { channel: string }): Promise<ActionResult> =>
  await runAction('administrator', async () => {
    demand(isInternalChannel(channel), NOT_FOUND)
    const restored = await db.delete(archivedChannel).where(eq(archivedChannel.path, channel)).returning({ path: archivedChannel.path })
    revalidatePath('/', 'layout')
    demand(restored.length > 0, 'Questo canale non è archiviato.')
    return { ok: true }
  })

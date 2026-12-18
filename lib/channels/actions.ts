'use server'

import { and, eq } from 'drizzle-orm'
import { refresh, revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { isValidPersonHandle, normalizeHandle } from '@/lib/accounts/handles'
import { team } from '@/lib/board'
import type { ActionResult } from '@/lib/action-result'
import { runAction } from '@/lib/run-action'
import { cancelSchedules } from '@/lib/board/schedules'
import { scheduleOwners } from '@/lib/external-agents'
import { db, pool } from '@/lib/db'
import { archivedChannel, channelMember, privateChannel } from '@/lib/db/schema'
import { isInternalMember } from '@/lib/spaces/access'
import { personId } from '@/lib/accounts/membership'
import type { SessionMember } from '@/lib/session'
import { openChannel } from './directory'
import { CHANNEL_PATTERN, HOME_CHANNEL, isInternalChannel, mayArchiveChannel, memberRemovalRefusal } from './policy'
import { channelPath, HOME_PATH, SCHEDULES_NOTICE_PATH } from './routes'
import { channelVisibility, INTERNAL_SCOPE } from './visibility'

const NOT_FOUND = { ok: false, error: 'Canale non trovato.' } as const

export async function createChannel({ name, isPrivate }: { name: string; isPrivate: boolean }): Promise<ActionResult> {
  return runAction('member', async (member) => {
    const path = name.trim().toLowerCase().replace(/^#/, '')
    if (!CHANNEL_PATTERN.test(path)) return { ok: false, error: 'Usa lettere minuscole, numeri e trattini.' }
    const result = await openChannel(team.as(member.handle), path, member.userId, isPrivate)
    if (result === 'archived') return { ok: false, error: 'Questo nome è di un canale archiviato.' }
    if (result === 'taken') return { ok: false, error: isPrivate ? 'Esiste già un canale con questo nome.' : 'Questo nome è già in uso.' }
    return arrive(channelPath(path))
  })
}

function arrive(path: string): never {
  revalidatePath('/', 'layout')
  redirect(path)
}

type MemberInput = { channel: string; handle: string }

function changeMembership(
  input: MemberInput,
  change: (member: SessionMember, targetId: string, handle: string) => Promise<ActionResult>,
): Promise<ActionResult> {
  return runAction('member', async (member) => {
    if (!CHANNEL_PATTERN.test(input.channel) || (await channelVisibility(pool, input.channel, member.userId, INTERNAL_SCOPE)) !== 'private') return NOT_FOUND
    const handle = normalizeHandle(input.handle)
    if (!isValidPersonHandle(handle)) return { ok: false, error: 'Handle non valido.' }
    const targetId = await personId(handle)
    if (!targetId || !(await isInternalMember(pool, targetId))) return { ok: false, error: `Nessuna persona con handle ${handle}.` }
    return change(member, targetId, handle)
  })
}

export async function addChannelMember(input: MemberInput): Promise<ActionResult> {
  return changeMembership(input, async (_, userId, handle) => {
    const inserted = await db
      .insert(channelMember)
      .values({ path: input.channel, userId })
      .onConflictDoNothing()
      .returning({ userId: channelMember.userId })
    if (!inserted.length) return { ok: false, error: `${handle} è già nel canale.` }
    refresh()
    return { ok: true }
  })
}

export async function removeChannelMember(input: MemberInput): Promise<ActionResult> {
  return changeMembership(input, async (member, userId) => {
    const owners = db.select({ owner: privateChannel.ownerUserId }).from(privateChannel)
    const [channel] = await owners.where(eq(privateChannel.path, input.channel))
    if (!channel) return NOT_FOUND
    const refusal = memberRemovalRefusal(channel.owner, member.userId, userId)
    if (refusal) return { ok: false, error: refusal }
    await db.delete(channelMember).where(and(eq(channelMember.path, input.channel), eq(channelMember.userId, userId)))
    const stopped = await stopSchedules(input.channel, userId)
    if (member.userId === userId) return leave(stopped)
    refresh()
    return stopped ? { ok: true } : { ok: true, warning: 'Accesso rimosso. Alcuni messaggi programmati potrebbero ancora partire.' }
  })
}

async function stopSchedules(channel: string, userId?: string): Promise<boolean> {
  try {
    await cancelSchedules({ channel, profiles: userId ? await scheduleOwners(userId) : undefined })
    return true
  } catch (error) {
    console.error('[t-board] channel schedule cancellation failed:', error)
    return false
  }
}

function leave(stopped: boolean): never {
  return arrive(stopped ? HOME_PATH : SCHEDULES_NOTICE_PATH)
}

export async function archiveChannel({ channel }: { channel: string }): Promise<ActionResult> {
  return runAction('administrator', async (administrator) => {
    if (!mayArchiveChannel(administrator, channel)) return { ok: false, error: `#${HOME_CHANNEL} non si può archiviare.` }
    if (!isInternalChannel(channel)) return NOT_FOUND
    await db.insert(archivedChannel).values({ path: channel, archivedBy: administrator.userId }).onConflictDoNothing()
    return leave(await stopSchedules(channel))
  })
}

export async function restoreChannel({ channel }: { channel: string }): Promise<ActionResult> {
  return runAction('administrator', async () => {
    if (!isInternalChannel(channel)) return NOT_FOUND
    const restored = await db.delete(archivedChannel).where(eq(archivedChannel.path, channel)).returning({ path: archivedChannel.path })
    revalidatePath('/', 'layout')
    return restored.length ? { ok: true } : { ok: false, error: 'Questo canale non è archiviato.' }
  })
}

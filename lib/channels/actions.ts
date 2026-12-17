'use server'

import { and, eq } from 'drizzle-orm'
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
import { channelVisibility, INTERNAL_SCOPE } from './visibility'

const NOT_FOUND = { ok: false, error: 'Canale non trovato.' } as const

export async function createChannel({ name, isPrivate }: { name: string; isPrivate: boolean }): Promise<ActionResult> {
  return runAction('member', async (member) => {
    const path = name.trim().toLowerCase().replace(/^#/, '')
    if (!CHANNEL_PATTERN.test(path)) return { ok: false, error: 'Usa lettere minuscole, numeri e trattini.' }
    const result = await openChannel(team.as(member.handle), path, member.userId, isPrivate)
    if (result === 'archived') return { ok: false, error: 'Questo nome è di un canale archiviato.' }
    if (result === 'taken') return { ok: false, error: isPrivate ? 'Esiste già un canale con questo nome.' : 'Questo nome è già in uso.' }
    return { ok: true, id: path }
  })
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
    const inserted = await db.insert(channelMember).values({ path: input.channel, userId }).onConflictDoNothing().returning({ userId: channelMember.userId })
    return inserted.length ? { ok: true } : { ok: false, error: `${handle} è già nel canale.` }
  })
}

export async function removeChannelMember(input: MemberInput): Promise<ActionResult> {
  return changeMembership(input, async (member, userId) => {
    const [channel] = await db.select({ owner: privateChannel.ownerUserId }).from(privateChannel).where(eq(privateChannel.path, input.channel))
    if (!channel) return NOT_FOUND
    const refusal = memberRemovalRefusal(channel.owner, member.userId, userId)
    if (refusal) return { ok: false, error: refusal }
    await db.delete(channelMember).where(and(eq(channelMember.path, input.channel), eq(channelMember.userId, userId)))
    return stopSchedules(input.channel, userId)
  })
}

async function stopSchedules(channel: string, userId?: string): Promise<ActionResult> {
  try {
    await cancelSchedules({ channel, profiles: userId ? await scheduleOwners(userId) : undefined })
    return { ok: true }
  } catch (error) {
    console.error('[t-board] channel schedule cancellation failed:', error)
    const change = userId ? 'Accesso rimosso' : 'Canale archiviato'
    return { ok: true, warning: `${change}. Alcuni messaggi programmati potrebbero ancora partire.` }
  }
}

export async function archiveChannel({ channel }: { channel: string }): Promise<ActionResult> {
  return runAction('administrator', async (administrator) => {
    if (!mayArchiveChannel(administrator, channel)) return { ok: false, error: `#${HOME_CHANNEL} non si può archiviare.` }
    if (!isInternalChannel(channel)) return NOT_FOUND
    await db.insert(archivedChannel).values({ path: channel, archivedBy: administrator.userId }).onConflictDoNothing()
    return stopSchedules(channel)
  })
}

export async function restoreChannel({ channel }: { channel: string }): Promise<ActionResult> {
  return runAction('administrator', async () => {
    if (!isInternalChannel(channel)) return NOT_FOUND
    const restored = await db.delete(archivedChannel).where(eq(archivedChannel.path, channel)).returning({ path: archivedChannel.path })
    return restored.length ? { ok: true } : { ok: false, error: 'Questo canale non è archiviato.' }
  })
}

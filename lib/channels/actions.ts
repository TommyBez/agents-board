'use server'

import { refresh, revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { normalizeHandle } from '@/lib/accounts/handles'
import type { ActionResult } from '@/lib/action-result'
import { runInSpace } from '@/lib/run-action'
import { channelPath, schedulesNoticePath } from '@/lib/spaces/routes'

import * as channels from './manage'
import type { Addition, Opening } from './manage'
import { CHANNEL_PATTERN, HOME_CHANNEL } from './policy'

const OPENING_REFUSALS: Record<Extract<Opening, { ok: false }>['reason'], string> = {
  name_taken: 'Questo nome è già in uso.',
  team_only: 'Solo il Team può aprire canali privati.',
}

const additionRefusals = (handle: string): Record<Extract<Addition, { ok: false }>['reason'], string> => ({
  not_found: 'Canale non trovato.',
  team_only: 'Solo le persone del Team che fanno parte del canale possono aggiungerne altre.',
  not_in_space: `Nessuna persona con handle ${handle} in questo spazio.`,
  already_in: `${handle} è già nel canale.`,
})

const arrive = (path: string): never => {
  revalidatePath('/', 'layout')
  redirect(path)
}

const leave = (space: string, stopped: boolean): never => arrive(stopped ? channelPath(space, HOME_CHANNEL) : schedulesNoticePath(space))

const settled = (stopped: boolean, done: string): ActionResult =>
  stopped ? { ok: true } : { ok: true, warning: `${done} Alcuni messaggi programmati potrebbero ancora partire.` }

interface ChannelTarget {
  space: string
  channel: string
}

type MemberTarget = ChannelTarget & { handle: string }

export const createChannel = async (input: { space: string; name: string; isPrivate: boolean }): Promise<ActionResult> =>
  await runInSpace(input.space, async ({ member: { userId }, space }) => {
    const name = input.name.trim().toLowerCase().replace(/^#/u, '')
    if (!CHANNEL_PATTERN.test(name)) {
      return { ok: false, error: 'Usa lettere minuscole, numeri e trattini.' }
    }
    const opening = await channels.openChannel(space, name, { userId, isPrivate: input.isPrivate })
    return opening.ok ? arrive(channelPath(space.path, name)) : { ok: false, error: OPENING_REFUSALS[opening.reason] }
  })

export const addChannelMember = async (input: MemberTarget): Promise<ActionResult> =>
  await runInSpace(input.space, async ({ member: { userId }, space }) => {
    const handle = normalizeHandle(input.handle)
    const addition = await channels.addToChannel(userId, space, input.channel, handle)
    if (!addition.ok) {
      return { ok: false, error: additionRefusals(handle)[addition.reason] }
    }
    refresh()
    return { ok: true }
  })

export const removeChannelMember = async (input: MemberTarget): Promise<ActionResult> =>
  await runInSpace(input.space, async ({ member: { userId }, space }) => {
    const { left, stopped } = await channels.removeFromChannel(userId, space, input.channel, normalizeHandle(input.handle))
    if (left) {
      return leave(input.space, stopped)
    }
    refresh()
    return settled(stopped, 'Accesso rimosso.')
  })

export const archiveChannel = async ({ space, channel, leaving = false }: ChannelTarget & { leaving?: boolean }): Promise<ActionResult> =>
  await runInSpace(space, async (session) => {
    const { stopped } = await channels.archiveChannel(session.member.userId, session.space, channel)
    if (leaving) {
      return leave(space, stopped)
    }
    revalidatePath('/', 'layout')
    return settled(stopped, 'Canale archiviato.')
  })

export const restoreChannel = async ({ space, channel }: ChannelTarget): Promise<ActionResult> =>
  await runInSpace(space, async (session) => {
    await channels.restoreChannel(session.space, channel)
    revalidatePath('/', 'layout')
    return { ok: true }
  })

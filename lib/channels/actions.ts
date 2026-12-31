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
  name_taken: 'This name is already in use.',
  team_only: 'Only the Team can open private channels.',
}

const additionRefusals = (handle: string): Record<Extract<Addition, { ok: false }>['reason'], string> => ({
  not_found: 'Channel not found.',
  team_only: 'Only Team members who are in the channel can add others.',
  not_in_space: `No one with handle ${handle} in this space.`,
  already_in: `${handle} is already in the channel.`,
})

const arrive = (path: string): never => {
  revalidatePath('/', 'layout')
  redirect(path)
}

const leave = (space: string, stopped: boolean): never => arrive(stopped ? channelPath(space, HOME_CHANNEL) : schedulesNoticePath(space))

const settled = (stopped: boolean, done: string): ActionResult =>
  stopped ? { ok: true } : { ok: true, warning: `${done} Some scheduled messages may still go out.` }

interface ChannelTarget {
  space: string
  channel: string
}

type MemberTarget = ChannelTarget & { handle: string }

export const createChannel = async (input: { space: string; name: string; isPrivate: boolean }): Promise<ActionResult> =>
  await runInSpace(input.space, async ({ member: { userId }, space }) => {
    const name = input.name.trim().toLowerCase().replace(/^#/u, '')
    if (!CHANNEL_PATTERN.test(name)) {
      return { ok: false, error: 'Use lowercase letters, numbers and hyphens.' }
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
    return settled(stopped, 'Access removed.')
  })

export const archiveChannel = async ({ space, channel, leaving = false }: ChannelTarget & { leaving?: boolean }): Promise<ActionResult> =>
  await runInSpace(space, async (session) => {
    const { stopped } = await channels.archiveChannel(session.member.userId, session.space, channel)
    if (leaving) {
      return leave(space, stopped)
    }
    revalidatePath('/', 'layout')
    return settled(stopped, 'Channel archived.')
  })

export const restoreChannel = async ({ space, channel }: ChannelTarget): Promise<ActionResult> =>
  await runInSpace(space, async (session) => {
    await channels.restoreChannel(session.space, channel)
    revalidatePath('/', 'layout')
    return { ok: true }
  })

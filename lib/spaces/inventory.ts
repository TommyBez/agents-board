import type { Board } from '@vercel/board'
import { pages } from '../board/pages'
import { CHANNEL_PATTERN } from '../channels/policy'
import { registerInternalChannels } from '../channels/visibility'
import type { Queryable } from '../db/queryable'
import { INTERNAL, SHARED_PATH } from './model'

async function contents(board: Board, channel: string) {
  let messages = 0,
    files = 0,
    tasks = 0
  for await (const threads of pages(async (before) => {
    const data = await board.threads({ channel, before, limit: 100 })
    return { items: data.threads, cursor: data.older }
  })) {
    for (const { message, replies } of threads) {
      messages++
      files += message.attachments.length
      if (message.task) tasks++
      if (!replies) continue
      for await (const batch of pages(async (cursor = message.id) => {
        const page = await board.thread(message.id, { after: cursor, limit: 200 })
        return { items: page.replies, cursor: page.replies.length === 200 ? page.replies.at(-1)!.id : null }
      })) {
        messages += batch.length
        for (const reply of batch) files += reply.attachments.length
      }
    }
  }
  return { messages, files, tasks }
}

export async function inspectSpaces(db: Queryable, board: Board, deep = false) {
  const {
    rows: [{ migrated }],
  } = await db.query<{ migrated: boolean }>(`select to_regclass('space_channel') is not null as migrated`)
  const {
    rows: [stats],
  } = await db.query(`select (select count(*)::int from "user") as accounts,
    (select count(*)::int from "oauthConsent") as grants,
    (select count(*)::int from channel_member) as "privateMembers",
    (select count(*)::int from mcp_agent_identity) as agents`)
  const { rows: restrictions } = await db.query<{ path: string; private: boolean; archived: boolean }>(`select coalesce(p.path,a.path) as path,
    p.path is not null as private,a.path is not null as archived from private_channel p full join archived_channel a using(path)`)
  const mapping = new Map<string, string>()
  if (migrated) {
    const { rows } = await db.query<{ path: string; organizationId: string }>('select path,"organizationId" from space_channel')
    for (const row of rows) mapping.set(row.path, row.organizationId)
  }
  const channels = new Set<string>()
  for await (const batch of pages(async (after) => {
    const data = await board.channels({ after, limit: 500 })
    return { items: data.channels, cursor: data.next }
  }))
    for (const item of batch) channels.add(item.path)
  const inventory = []
  const paths = new Set([...channels, ...mapping.keys(), ...restrictions.map((r) => r.path)])
  for (const path of [...paths].sort()) {
    const bound = mapping.get(path)
    const restricted = restrictions.find((r) => r.path === path)
    const present = channels.has(path)
    const incompatible = !CHANNEL_PATTERN.test(path) || (SHARED_PATH.test(path) && (!bound || bound === INTERNAL || restricted))
    const status = incompatible ? 'conflict' : bound ? (bound === INTERNAL ? 'internal' : 'shared') : restricted ? 'restricted' : 'unclassified'
    inventory.push({
      path,
      status,
      present,
      private: !!restricted?.private,
      archived: !!restricted?.archived,
      ...(deep && present ? await contents(board, path) : {}),
    })
  }
  const schedules = (await board.schedules({})).map((row) => ({ id: row.id, channel: row.channel }))
  return { migrated, ...stats, channels: inventory, schedules }
}

export async function mapExistingChannels(db: Queryable, report: Awaited<ReturnType<typeof inspectSpaces>>, chosen: string[]) {
  if (!report.migrated || !chosen.length || report.channels.some((item) => item.status === 'conflict'))
    throw new Error('Review the inventory and migrations first.')
  const eligible = new Set(report.channels.filter((item) => item.status === 'unclassified' && item.present).map((item) => item.path))
  if (chosen.some((path) => !eligible.has(path))) throw new Error('Only listed, unclassified public channels can be assigned to Interno.')
  await registerInternalChannels(db, chosen)
}

import 'server-only'
import { and, eq, gt, inArray, isNotNull } from 'drizzle-orm'
import { channelPath } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import { db, pool } from '@/lib/db'
import { mcpEventSubscription as subscriptions, oauthConsent } from '@/lib/db/schema'
import type { TaskState } from '@/lib/tasks/policy'
import { eventOwner, parseFilters } from './policy'
import { TASK_CHANGED, workspaceId } from './source'

const taskScopes: Record<TaskState, string> = {
  ready: 'Task pronti',
  waiting: 'Task in attesa',
  claimed: 'Task in corso',
  blocked: 'Task bloccati',
  completed: 'Task completati',
  canceled: 'Task annullati',
  failed: 'Task falliti',
}

export async function eventSettings(userId: string) {
  const sourceId = workspaceId()
  const [access, rows] = await Promise.all([
    channelAccess(pool, userId),
    db
      .select({
        id: subscriptions.id,
        name: subscriptions.name,
        clientId: oauthConsent.clientId,
        authorizedAt: oauthConsent.updatedAt,
        principal: subscriptions.principal,
        args: subscriptions.arguments,
        last: subscriptions.lastDeliveryAt,
        expires: subscriptions.expiresAt,
        suspended: subscriptions.suspended,
        lastError: subscriptions.lastError,
      })
      .from(subscriptions)
      .innerJoin(oauthConsent, eq(subscriptions.consentId, oauthConsent.id))
      .where(
        and(
          eq(oauthConsent.userId, userId),
          eq(subscriptions.sourceId, sourceId),
          isNotNull(subscriptions.generation),
          gt(subscriptions.expiresAt, new Date()),
        ),
      )
      .orderBy(subscriptions.activatedAt),
  ])
  const watches = rows.flatMap((row) => {
    if (eventOwner(row.principal).authorizedAt !== row.authorizedAt.getTime()) return []
    const { channel, thread_id, roots_only, state } = parseFilters(row.name, row.args)
    const hidden = channel && !access.canRead(channel)
    const target = hidden ? 'Canale non accessibile' : channel ? `#${channel}` : 'Tutti i canali accessibili'
    const messages = thread_id ? 'Discussione' : roots_only ? 'Nuove discussioni' : 'Messaggi e risposte'
    const tasks = state ? taskScopes[state] : 'Aggiornamenti task'
    const scope = row.name === TASK_CHANGED ? tasks : messages
    const href = channel && !hidden ? channelPath(channel) + (thread_id ? `?thread=${encodeURIComponent(thread_id)}` : '') : null
    return [
      {
        id: row.id,
        clientId: row.clientId,
        target,
        scope,
        href,
        thread: href ? thread_id : undefined,
        last: row.last,
        expires: row.expires,
        state: hidden || row.suspended ? 'In pausa' : row.lastError ? 'Consegna fallita' : 'Attiva',
      },
    ]
  })
  return { watches }
}

export async function cancelWatch(userId: string, id: string) {
  const owned = db.select({ id: oauthConsent.id }).from(oauthConsent).where(eq(oauthConsent.userId, userId))
  const removed = await db
    .delete(subscriptions)
    .where(and(eq(subscriptions.id, id), eq(subscriptions.sourceId, workspaceId()), inArray(subscriptions.consentId, owned)))
    .returning({ id: subscriptions.id })
  return removed.length === 1
}

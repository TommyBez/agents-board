'use server'

import { revalidatePath } from 'next/cache'
import { and, eq } from 'drizzle-orm'
import { failureWording } from '@/lib/action-errors'
import { db } from '@/lib/db'
import { member } from '@/lib/db/schema'
import { MentionError } from '@/lib/mentions'
import { getSessionMember, getSessionUser } from '@/lib/session'
import { humanActor } from '@/lib/spaces/actor'
import { answerDecision, deliverDecision, type Choice } from '@/lib/spaces/decisions'
import { markSeen } from '@/lib/spaces/feed'
import { acceptInvitation, inviteToSpace, resumeInvitation } from '@/lib/spaces/invitations'
import { changeParticipant, changeStatus, createSpace, revokeInvitation, setConnection } from '@/lib/spaces/manage'
import { SpaceError, spacePath, SPACES, type Side, type SpaceStatus } from '@/lib/spaces/model'
import { dismissWelcome, postToSpace, workOnRequest, type PostInput } from '@/lib/spaces/work'

export type Outcome = { ok: true; notice?: string; href?: string } | { ok: false; error: string }

export async function seen(path: string, id: string, revision: string) {
  const me = await getSessionMember()
  if (!me) return
  await markSeen(await humanActor(me, path), id, revision)
}

async function apply(data: FormData): Promise<Outcome> {
  const field = (name: string) => String(data.get(name) ?? '').trim()
  const intent = field('intent')
  const path = field('path')
  const me = await getSessionUser()
  if (!me) throw new SpaceError('Sessione scaduta. Accedi e riprova.')
  const { userId } = me
  const notice = (message: string): Outcome => ({ ok: true, notice: message })
  if (intent === 'accept') {
    const next = field('resume') ? await resumeInvitation(userId, field('resume')) : await acceptInvitation(userId, field('invite'))
    return { ok: true, href: me.onboarded ? spacePath(next) : '/onboarding?spazio=' + next }
  }
  if (!me.onboarded) throw new SpaceError('Completa il profilo per continuare.')
  switch (intent) {
    case 'create': {
      const next = await createSpace(me, field('name'), field('purpose'), field('example'), field('email'))
      return { ok: true, href: spacePath(next) + '/accessi' }
    }
    case 'status': {
      const state = field('status') as SpaceStatus
      await changeStatus(userId, path, state)
      return notice(state === 'active' ? 'Spazio attivo.' : state === 'paused' ? 'Accessi sospesi.' : 'Spazio archiviato.')
    }
    case 'invite':
      await inviteToSpace(userId, path, field('email'), field('side') as Side, field('agents') === 'on')
      return notice('Invito inviato a ' + field('email') + '.')
    case 'revoke':
      await revokeInvitation(userId, path, field('invitation'))
      return notice('Invito revocato.')
    case 'connection':
      await setConnection(userId, path, field('target'), field('client'), field('state') === 'enable')
      return notice(field('state') === 'enable' ? 'Collegamento abilitato.' : 'Accesso ritirato.')
    case 'person': {
      const op = field('op')
      if (op !== 'remove' && op !== 'allow' && op !== 'stop' && op !== 'lead') throw new SpaceError('Scegli un’azione valida.')
      await changeParticipant(userId, path, field('target'), op)
      return notice(op === 'remove' ? 'Accessi ritirati. Controlla gli incarichi ancora aperti.' : 'Permessi aggiornati.')
    }
  }
  const actor = await humanActor(me, path)
  switch (intent) {
    case 'welcome':
      await dismissWelcome(actor)
      return { ok: true }
    case 'reminders':
      await db
        .update(member)
        .set({ reminders: field('state') === 'enable' })
        .where(and(eq(member.userId, userId), eq(member.organizationId, actor.space.id)))
      return notice('Preferenze aggiornate.')
    case 'post': {
      const files = data.getAll('files').filter((file): file is File => file instanceof File && Boolean(file.name))
      const href = await postToSpace(actor, {
        files,
        key: field('key'),
        type: field('mode') as PostInput['type'],
        to: field('to') || undefined,
        thread: field('thread'),
        text: field('text'),
        expected: field('expected'),
        project: field('project'),
        due: field('due'),
        internalChannel: field('internalChannel'),
      })
      return { ok: true, href }
    }
    case 'work':
      return notice(
        await workOnRequest(actor, {
          action: field('op'),
          task: field('task'),
          epoch: Number(field('epoch')),
          note: field('note'),
          to: field('to'),
          expected: field('expected'),
          side: field('side'),
          consequence: field('consequence'),
          version: Number(field('version')) || undefined,
        }),
      )
    case 'decide':
    case 'deliver': {
      const status =
        intent === 'deliver'
          ? await deliverDecision(actor, field('id'))
          : await answerDecision(actor, field('id'), Number(field('version')), field('choice') as Choice, field('detail'))
      return notice(
        {
          revision: 'Modifiche richieste. L’incarico resta fermo.',
          resumed: 'Risposta registrata. L’incarico può ripartire.',
          answered: 'Decisione registrata · ripresa in attesa',
          superseded: 'Il contenuto è cambiato. Serve una nuova decisione.',
        }[status],
      )
    }
    default:
      throw new SpaceError('Operazione non disponibile.')
  }
}

export async function submitSpaceForm(data: FormData): Promise<Outcome> {
  try {
    const result = await apply(data)
    if (result.ok) revalidatePath(SPACES, 'layout')
    return result
  } catch (error) {
    if (error instanceof SpaceError) return { ok: false, error: error.message }
    if (error instanceof MentionError) return { ok: false, error: 'Una menzione non è valida in questo spazio.' }
    const message = failureWording(error)
    if (!message) console.error('[t-board] space operation failed', error instanceof Error ? error.name : 'unknown')
    return { ok: false, error: message ?? 'Operazione non confermata. Controlla lo stato e riprova.' }
  }
}

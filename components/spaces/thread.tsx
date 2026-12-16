import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import type { MessageView } from '@vercel/board'
import { ArrowLeft, ArrowRight, CheckCircle2, CircleHelp, FileDown, Hand, LockKeyhole, MessageSquare, Timer } from 'lucide-react'
import { MessageBody } from '@/components/t-board/message-body'
import { AuthorAvatar } from '@/components/t-board/author'
import { formatDate } from '@/lib/accounts/dates'
import { team } from '@/lib/board'
import { handleOf } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { listChannels } from '@/lib/channels/directory'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import type { HumanActor } from '@/lib/spaces/actor'
import { agentMentions, webName } from '@/lib/spaces/directory'
import { authorOf } from '@/lib/board/actors'
import type { Identities } from '@/lib/external-agents'
import type { sharedThread } from '@/lib/spaces/feed'
import { sharedThreadPath, sideTitle, type Participant } from '@/lib/spaces/model'
import { taskCapabilities } from '@/lib/tasks/policy'
import { TASK_STATE } from '@/lib/tasks/state'
import { DecisionForm } from './choice'
import { Composer } from './composer'
import { CopyLink, KeepCurrent, SpaceForm } from './controls'
import { body, link, Panel, subheading } from './frame'
import { Skeleton } from '@/components/skeleton'
import { ConversationSkeleton } from './skeletons'

type Thread = NonNullable<Awaited<ReturnType<typeof sharedThread>>>
type View = { actor: HumanActor; thread: Thread; people: Participant[]; preview: boolean }
type Decision = Thread['history'][number]

function Bubble({
  message,
  person,
  actor,
  mentions,
  identities,
}: {
  message: MessageView
  person?: Participant
  actor: HumanActor
  mentions: Map<string, string>
  identities: Identities
}) {
  const handle = handleOf(message)
  const author = authorOf(handle, identities)
  const agent = author.kind === 'external-agent' && author.via ? author : undefined
  return (
    <article className="flex min-w-0 items-start gap-3">
      <AuthorAvatar name={person?.name ?? agent?.name} handle={handle} kind={person?.kind ?? author.kind} />
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
          <strong className="text-[15px] font-semibold text-foreground">{person?.name ?? (agent ? webName(agent.name) : '@' + handle)}</strong>
          {agent?.via && <span className="rounded bg-violet-50 px-1.5 text-violet-800">Agente via @{agent.via}</span>}
          {person ? <span>{sideTitle(person.side, actor.space.name)}</span> : <span>Non più attivo</span>}
          <time dateTime={message.createdAt} className="text-xs">
            {formatDate(new Date(message.createdAt))}
          </time>
        </div>
        <div className="text-[15px] leading-relaxed">
          <MessageBody text={mentionsAsHandles(message.text, mentions)} />
        </div>
        {message.labels.risultato && (
          <p className="mt-2 text-sm">
            <strong>Risultato atteso</strong> · {message.labels.risultato}
          </p>
        )}
        {message.attachments.map((file) => (
          <a
            key={file.id}
            className="mt-3 flex w-fit max-w-full items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium text-primary hover:bg-muted"
            href={'/api/files?' + new URLSearchParams({ space: actor.space.path, message: message.id, file: file.id })}
            download
          >
            <FileDown size={16} className="shrink-0" />
            {file.name} <span className="shrink-0 text-xs text-muted-foreground">{Math.ceil(file.size / 1024)} KB</span>
          </a>
        ))}
        <div className="flex flex-wrap gap-1">
          {Object.entries(message.reactions)
            .filter(([, actors]) => actors.length)
            .map(([emoji, actors]) => (
              <span className="mt-1 rounded-full bg-muted px-2 text-xs" key={emoji}>
                {emoji} {actors.length}
              </span>
            ))}
        </div>
      </div>
    </article>
  )
}

function DecisionCard({ actor, record, preview, requester }: { actor: HumanActor; record: Decision; preview: boolean; requester?: Participant }) {
  const who = requester?.via ? requester.name + ' via @' + requester.via : '@' + record.requestedBy
  const expired = record.status === 'waiting' && record.expiresAt <= new Date()
  const mine = !preview && record.deciderId === actor.person.userId
  return (
    <Panel className="space-y-4 border-amber-200 bg-amber-50/60 p-5 sm:p-6">
      <div className="flex items-start gap-2 text-sm font-semibold text-amber-950">
        <CircleHelp size={18} className="mt-0.5 shrink-0" />
        {record.status === 'answered'
          ? 'Decisione registrata · ripresa in attesa'
          : record.status === 'revision'
            ? 'Modifiche richieste'
            : record.status === 'superseded' || expired
              ? 'Serve una nuova proposta'
              : mine
                ? 'Serve una tua risposta'
                : 'Decisione in attesa'}
        <span className="ml-auto shrink-0 font-mono text-xs">v{record.version}</span>
      </div>
      <div>
        <h2 className={subheading}>{record.question}</h2>
        <p className="mt-2 text-[15px] leading-relaxed">{record.consequence}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 border-y border-amber-200 py-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Chi chiede</dt>
          <dd>{who}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Chi decide</dt>
          <dd>
            {record.handle ? '@' + record.handle : 'Referente da indicare'} · {sideTitle(record.side, actor.space.name)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Visibile a</dt>
          <dd>{actor.space.name} e il team</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Entro il</dt>
          <dd>{formatDate(record.expiresAt)}</dd>
        </div>
      </dl>
      {expired || !record.handle || record.status === 'superseded' ? (
        <p className={body}>Incarico sospeso fino alla nuova proposta.</p>
      ) : record.status === 'answered' ? (
        <>
          <p className={body}>Risposta salvata. Consegna non confermata.</p>
          {mine && (
            <SpaceForm intent="deliver" path={actor.space.path} values={{ id: record.id }}>
              <button className="button">Riprova consegna</button>
            </SpaceForm>
          )}
        </>
      ) : record.status === 'revision' ? (
        <p className={body}>
          Serve una nuova proposta da {who}. {record.answer}
        </p>
      ) : mine && record.status === 'waiting' ? (
        <DecisionForm path={actor.space.path} key={record.id} id={record.id} version={record.version} />
      ) : null}
    </Panel>
  )
}

function Receiver({ people }: { people: Participant[] }) {
  return (
    <label className="label">
      Affida a
      <select name="to" className="field" required defaultValue="">
        <option value="">Scegli il responsabile</option>
        {people
          .filter((p) => p.canWrite)
          .map((p) => (
            <option key={p.handle} value={p.handle}>
              {p.name} · {p.via ? 'via @' + p.via : '@' + p.handle}
            </option>
          ))}
      </select>
    </label>
  )
}

async function Work({ actor, thread, people, preview }: View) {
  const { root, task, history } = thread
  const path = actor.space.path
  if (!task)
    return !preview && handleOf(root) === actor.profile ? (
      <details className="mt-4 border-t pt-3">
        <summary className={link}>
          Trasforma in incarico <ArrowRight size={15} />
        </summary>
        <SpaceForm intent="work" path={path} values={{ op: 'promote', task: root.id, epoch: root.revision }} className="mt-3 space-y-3">
          <Receiver people={people} />
          <label className="label">
            Risultato atteso
            <textarea name="note" className="field" maxLength={240} required />
          </label>
          <button className="button primary">Affida nello stesso thread</button>
        </SpaceForm>
      </details>
    ) : null
  const can = taskCapabilities(task.root, actor, await actor.identities(), await boardPrincipal(team))
  const owner = people.find((p) => p.handle === (task.claimedBy ?? task.assignee))
  const values = { task: root.id, epoch: task.epoch, expected: task.assignee ?? '' }
  const simple = (op: string, label: string) => (
    <SpaceForm intent="work" path={path} values={{ ...values, op }}>
      <button className={'button ' + (op === 'claim' ? 'primary' : '')}>
        {op === 'claim' && <Hand />}
        {label}
      </button>
    </SpaceForm>
  )
  const ask = can.held || (task.state === 'blocked' && history[0]?.requestedBy === actor.profile && history[0].status !== 'answered')
  const previous = task.state === 'blocked' ? history[0] : undefined
  const description =
    task.state === 'ready'
      ? 'Da prendere'
      : task.state === 'claimed'
        ? 'In lavorazione'
        : task.state === 'blocked'
          ? 'Sospeso per decisione'
          : TASK_STATE[task.state].name
  return (
    <div className="mt-5 space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={'rounded-md px-2 py-1 font-medium ' + TASK_STATE[task.state].tone}>{description}</span>
        {task.assignee && (
          <span className="font-medium">
            {owner?.name ?? '@' + task.assignee}
            {owner?.via && ' via @' + owner.via}
          </span>
        )}
        {task.project && <span className={body}>· {task.project}</span>}
        {task.due && <span className={body}>Entro il {formatDate(new Date(task.due), 'day')}</span>}
      </div>
      {task.claimUntil && (
        <p className={'flex items-start gap-2 ' + body}>
          <Timer size={16} aria-hidden className="mt-1 shrink-0" />
          Presa in carico fino al {formatDate(new Date(task.claimUntil))}
        </p>
      )}
      {task.state === 'ready' && !owner && (
        <p className="text-sm text-destructive">Il destinatario non è più attivo. Serve un nuovo responsabile.</p>
      )}
      {task.result && (
        <div className="rounded-xl bg-emerald-50 p-4 text-emerald-950">
          <h2 className="mb-2 flex items-center gap-2 font-semibold">
            <CheckCircle2 size={17} />
            Risultato consegnato
          </h2>
          <p className="whitespace-pre-line text-[15px] leading-relaxed">{task.result}</p>
        </div>
      )}
      {task.reason && <p className="whitespace-pre-line rounded-lg bg-sidebar p-3 text-sm">{task.reason}</p>}
      {!preview && (
        <>
          <div className="flex flex-wrap gap-2 empty:hidden">
            {can.claim && simple('claim', 'Prendi in carico')}
            {can.held && simple('renew', 'Rinnova')}
            {can.held && simple('release', 'Rimetti in coda')}
            {can.reopen && simple('retry', 'Riprova')}
          </div>
          {can.held && (
            <SpaceForm intent="work" path={path} values={{ ...values, op: 'complete' }} className="space-y-3 rounded-xl bg-sidebar p-4">
              <label className="label">
                Risultato finale
                <textarea name="note" className="field" required rows={3} maxLength={500} placeholder="Sintesi della consegna" />
              </label>
              <button className="button primary">
                Consegna e chiudi <CheckCircle2 />
              </button>
            </SpaceForm>
          )}
          {ask && (
            <details key={previous?.id ?? 'ask'}>
              <summary className={link}>
                <CircleHelp size={15} />
                {previous ? 'Riformula la proposta' : 'Chiedi una decisione'}
              </summary>
              <SpaceForm
                intent="work"
                path={path}
                values={{ ...values, op: 'ask', version: history[0]?.version ?? 0 }}
                className="mt-3 space-y-3"
              >
                {previous && <p className={body}>Sostituisce la versione {previous.version}.</p>}
                <label className="label">
                  A chi spetta la scelta?
                  <select name="side" className="field" required defaultValue={previous?.side ?? ''}>
                    <option value="">Scegli il referente</option>
                    <option value="client">{actor.space.name}</option>
                    <option value="studio">Team</option>
                  </select>
                </label>
                <label className="label">
                  Domanda
                  <textarea defaultValue={previous?.question} name="note" className="field" required maxLength={500} />
                </label>
                <label className="label">
                  Cosa succede se accetta?
                  <textarea defaultValue={previous?.consequence} name="consequence" required className="field" maxLength={500} />
                </label>
                <button className="button primary">{previous ? 'Invia nuova proposta' : 'Sospendi e chiedi'}</button>
              </SpaceForm>
            </details>
          )}
          {(
            [
              ['assign', 'Riassegna', can.assign],
              ['fail', 'Segnala impedimento', can.held],
              ['cancel', 'Annulla incarico', can.cancel],
            ] as const
          ).map(
            ([op, label, allowed]) =>
              allowed && (
                <details key={op}>
                  <summary className="cursor-pointer text-sm font-medium text-muted-foreground">{label}</summary>
                  <SpaceForm intent="work" path={path} values={{ ...values, op }} className="mt-3 space-y-3">
                    {op === 'assign' && <Receiver people={people} />}
                    <label className="label">
                      Motivo
                      <textarea name="note" required maxLength={500} className="field" />
                    </label>
                    <button className={'button ' + (op === 'cancel' ? 'danger' : '')}>{label}</button>
                  </SpaceForm>
                </details>
              ),
          )}
        </>
      )}
    </div>
  )
}

interface ThreadPanelProps {
  id: string
  actor: HumanActor
  thread: ReturnType<typeof sharedThread>
  people: Promise<Participant[]>
  preview: boolean
  back: string
  discuss: boolean
  fromInside: boolean
}

async function Current({ actor, thread }: ThreadPanelProps) {
  const loaded = await thread
  return loaded && <KeepCurrent path={actor.space.path} id={loaded.root.id} revision={loaded.more ? undefined : loaded.revision} />
}

async function InternalComposer({ actor, thread, recipients }: { actor: HumanActor; thread: string; recipients: Participant[] }) {
  const channels = await listChannels(await channelAccess(pool, actor.person.userId))
  return (
    <Composer
      key={thread + 'internal'}
      mode="internal"
      internalChannels={channels}
      thread={thread}
      space={actor.space}
      viewer={actor.profile}
      recipients={recipients}
    />
  )
}

export function ThreadPanel(props: ThreadPanelProps) {
  const { space } = props.actor
  return (
    <div className="mx-auto max-w-[820px] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={props.back} className={link}>
          <ArrowLeft size={17} />
          Richieste
        </Link>
        {!props.preview && (
          <div className="flex items-center gap-1.5">
            <CopyLink url={sharedThreadPath(space.path, props.id)} />
            <Suspense fallback={<span className="size-8" />}>
              <Current {...props} />
            </Suspense>
          </div>
        )}
      </div>
      <h1 className="sr-only">Richiesta in {space.name}</h1>
      <Suspense fallback={<ConversationSkeleton />}>
        <Conversation {...props} />
      </Suspense>
    </div>
  )
}

async function Conversation({ actor, preview, discuss, fromInside, ...data }: ThreadPanelProps) {
  const [thread, people, identities] = await Promise.all([data.thread, data.people, actor.identities()])
  if (!thread) notFound()
  const { root, task, replies, history } = thread
  const { space } = actor
  const path = sharedThreadPath(space.path, root.id)
  const directory = new Map(people.map((person) => [person.handle, person]))
  const internal = discuss && !preview && space.side === 'studio'
  const recipients = people.filter((p) => p.canWrite)
  const mentions = await agentMentions(identities)
  const bubble = (message: MessageView) => (
    <Bubble
      identities={identities}
      mentions={mentions}
      key={message.id}
      message={message}
      actor={actor}
      person={directory.get(handleOf(message))}
    />
  )
  const record = history[0]
  return (
    <>
      <Panel className="p-5 sm:p-6">
        <p className="mb-4 text-[13px] font-medium text-muted-foreground">Condiviso · {space.name}</p>
        {bubble(root)}
        <Work actor={actor} thread={thread} people={people} preview={preview} />
      </Panel>
      {record && (task?.state === 'blocked' || record.status === 'answered') && (
        <DecisionCard actor={actor} requester={directory.get(record.requestedBy)} record={record} preview={preview} />
      )}
      {(history.length > 1 || (history.length === 1 && (record?.status !== 'waiting' || task?.state !== 'blocked'))) && (
        <details className="rounded-xl border bg-white p-4 text-sm">
          <summary className="font-medium">Storico decisioni · {history.length}</summary>
          {history.map((row) => (
            <div key={row.id} className="mt-3 space-y-1 border-t pt-3">
              <p className="font-semibold">
                v{row.version} · {row.question}
              </p>
              <p>{row.consequence}</p>
              <p className={body}>
                {row.handle ? '@' + row.handle : 'Referente da indicare'} ·{' '}
                {row.choice === 'limit'
                  ? 'Con limiti'
                  : row.choice === 'revise'
                    ? 'Modifiche richieste'
                    : row.choice === 'accept'
                      ? 'Confermata'
                      : row.status === 'superseded'
                        ? 'Superata'
                        : 'In attesa'}{' '}
                · {formatDate(row.decidedAt ?? row.createdAt)}
              </p>
              {row.answer && <p>{row.answer}</p>}
            </div>
          ))}
        </details>
      )}
      {replies.length > 0 && (
        <Panel className="divide-y">
          {replies.map((message) => (
            <div className="p-5 sm:px-6" key={message.id}>
              {bubble(message)}
            </div>
          ))}
          {thread.more && (
            <Link className={'m-5 ' + link} href={path + '&dopo=' + thread.more + (preview ? '&anteprima=1' : '')}>
              Altre risposte <ArrowRight size={14} />
            </Link>
          )}
        </Panel>
      )}
      {!preview && (
        <>
          {space.side === 'studio' && (
            <div className="flex justify-end">
              <Link href={internal ? path : path + '&interno=1#scrivi'} className="button small">
                {internal ? <MessageSquare /> : <LockKeyhole />}
                {internal ? 'Torna alla risposta condivisa' : 'Discuti in Interno'}
              </Link>
            </div>
          )}
          {internal ? (
            <Suspense fallback={<Skeleton className="h-64 rounded-2xl" />}>
              <InternalComposer actor={actor} thread={root.id} recipients={recipients} />
            </Suspense>
          ) : (
            <Composer
              key={root.id + (fromInside ? 'from-inside' : 'response')}
              mode="reply"
              fromInside={fromInside && space.side === 'studio'}
              thread={root.id}
              space={space}
              viewer={actor.profile}
              recipients={recipients}
            />
          )}
        </>
      )}
    </>
  )
}

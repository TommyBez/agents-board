import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import type { MessageView } from '@vercel/board'
import { ArrowLeft, ArrowRight, LockKeyhole, MessageSquare } from 'lucide-react'
import { Skeleton } from '@/components/skeleton'
import { handleOf } from '@/lib/board/actors'
import { actorLabel } from '@/lib/mentions'
import type { HumanActor } from '@/lib/spaces/actor'
import { agentMentions, nameDirectory } from '@/lib/spaces/directory'
import { discussionChannels } from '@/lib/spaces/discussions'
import { sharedThreadPath } from '@/lib/spaces/routes'
import type { SharedThread } from '@/lib/spaces/thread'
import type { SpaceViewer } from '@/lib/spaces/viewer'
import { Bubble } from './bubble'
import { InternalComposer } from './composer/internal'
import { ReplyComposer } from './composer/reply'
import { CopyLink } from './copy-link'
import { DecisionCard, DecisionHistory } from './decision'
import { CONVERSATION, ThreadColumn } from './layouts'
import { RefreshButton } from './live-refresh'
import { MarkSeen } from './mark-seen'
import { link, Panel } from './panel'
import { RequestPanel } from './request-panel'
import { ConversationSkeleton } from './skeletons'

interface ThreadPanelProps {
  id: string
  actor: HumanActor
  viewer: SpaceViewer
  thread: Promise<SharedThread | null>
  back: string
  discuss: boolean
  fromInside: boolean
}

async function InternalDiscussion({ actor, thread }: { actor: HumanActor; thread: string }) {
  const channels = await discussionChannels(actor)
  return <InternalComposer channels={channels} thread={thread} space={actor.shared.space.path} writer={actor.profile} />
}

export function ThreadPanel(props: ThreadPanelProps) {
  const { space } = props.actor.shared
  return (
    <ThreadColumn>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={props.back} className={link}>
          <ArrowLeft size={17} />
          Richieste
        </Link>
        {props.viewer.person && (
          <div className="flex items-center gap-1.5">
            <CopyLink path={sharedThreadPath(space.path, props.id)} />
            <RefreshButton />
          </div>
        )}
      </div>
      <h1 className="sr-only">Richiesta in {space.name}</h1>
      <Suspense fallback={<ConversationSkeleton />}>
        <Conversation {...props} />
      </Suspense>
    </ThreadColumn>
  )
}

async function Conversation({ actor, viewer, discuss, fromInside, ...data }: ThreadPanelProps) {
  const [thread, people, identities] = await Promise.all([data.thread, actor.people(), actor.identities()])
  if (!thread) notFound()
  const { root, task, replies, history, progress, more } = thread
  const { space } = actor.shared
  const present = new Map(people.map((person) => [person.handle, person]))
  const named = nameDirectory(people, identities)
  const internal = discuss && viewer.canDiscuss
  const reviewed = fromInside && viewer.canDiscuss
  const mentions = await agentMentions(identities)
  const bubble = (message: MessageView) => (
    <Bubble
      key={message.id}
      message={message}
      author={named(handleOf(message))}
      person={present.get(handleOf(message))}
      space={space}
      mentions={mentions}
    />
  )
  const [record] = history
  const { phase, decides } = progress
  const blocked = task?.state === 'blocked'
  return (
    <>
      <Panel className={CONVERSATION}>
        <p className="mb-4 text-[13px] font-medium text-muted-foreground">Condiviso · {space.name}</p>
        {bubble(root)}
        <RequestPanel space={space} thread={thread} people={people} />
      </Panel>
      {phase && (blocked || phase === 'answered') && (
        <DecisionCard space={space} record={record} phase={phase} decides={decides} who={actorLabel(named(record.requestedBy))} />
      )}
      {(history.length > 1 || (history.length === 1 && (record.status !== 'waiting' || !blocked))) && <DecisionHistory history={history} />}
      {replies.length > 0 && (
        <Panel className="divide-y">
          {replies.map((message) => (
            <div className="p-5 sm:px-6" key={message.id}>
              {bubble(message)}
            </div>
          ))}
          {more && (
            <Link className={'m-5 ' + link} href={sharedThreadPath(space.path, root.id, { preview: viewer.preview, after: more })}>
              Altre risposte <ArrowRight size={14} />
            </Link>
          )}
        </Panel>
      )}
      {viewer.person && (
        <>
          {!more && <MarkSeen space={space.path} thread={root.id} revision={thread.revision} />}
          {viewer.canDiscuss && (
            <div className="flex justify-end">
              <Link href={sharedThreadPath(space.path, root.id, { internal: !internal })} className="button small">
                {internal ? <MessageSquare /> : <LockKeyhole />}
                {internal ? 'Torna alla risposta condivisa' : 'Discuti in Interno'}
              </Link>
            </div>
          )}
          {internal ? (
            <Suspense fallback={<Skeleton className="h-64 rounded-2xl" />}>
              <InternalDiscussion actor={actor} thread={root.id} />
            </Suspense>
          ) : (
            <ReplyComposer
              reviewed={reviewed}
              thread={root.id}
              space={space}
              writer={viewer.person.handle}
              recipients={people.filter((person) => person.canWrite)}
            />
          )}
        </>
      )}
    </>
  )
}

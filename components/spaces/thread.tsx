import type { MessageView } from '@vercel/board'
import { ArrowLeft, ArrowRight, LockKeyhole, MessageSquare } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'

import { Skeleton } from '@/components/skeleton'
import { handleOf } from '@/lib/board/actors'
import { actorLabel } from '@/lib/mentions'
import type { HumanActor } from '@/lib/spaces/actor'
import { agentMentions, nameDirectory } from '@/lib/spaces/directory'
import { discussionChannels } from '@/lib/spaces/discussions'
import type { Space } from '@/lib/spaces/model'
import { sharedThreadPath, spacePath } from '@/lib/spaces/routes'
import type { ThreadQuery } from '@/lib/spaces/routes'
import { sharedThread } from '@/lib/spaces/thread'
import type { SpaceViewer } from '@/lib/spaces/viewer'

import { Bubble } from './bubble'
import { InternalComposer } from './composer/internal'
import { ReplyComposer } from './composer/reply'
import { CopyLink } from './copy-link'
import { DecisionCard, DecisionHistory } from './decision'
import { CONVERSATION, ThreadColumn } from './layouts'
import { MarkSeen } from './mark-seen'
import { link, Panel } from './panel'
import { RequestPanel } from './request-panel'
import { ConversationSkeleton } from './skeletons'

type Session = () => Promise<{ space: Space; actor: HumanActor; viewer: SpaceViewer }>

interface ThreadPanelProps {
  path: string
  id: string
  query: ThreadQuery
  session: Session
}

const InternalDiscussion = async ({ actor, thread }: { actor: HumanActor; thread: string }) => {
  const channels = await discussionChannels(actor)
  return <InternalComposer channels={channels} thread={thread} space={actor.shared.space.path} writer={actor.profile} />
}

const ShareLink = async ({ path, id, session }: Omit<ThreadPanelProps, 'query'>) => {
  const { viewer } = await session()
  return viewer.person && <CopyLink path={sharedThreadPath(path, id)} />
}

const Title = async ({ session }: Pick<ThreadPanelProps, 'session'>) => {
  const { space } = await session()
  return <h1 className="sr-only">Richiesta in {space.name}</h1>
}

export const ThreadPanel = (props: ThreadPanelProps) => {
  const { path, query } = props
  return (
    <ThreadColumn>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={spacePath(path, { preview: query.preview, ...query.filters })} className={link}>
          <ArrowLeft size={17} />
          Richieste
        </Link>
        <Suspense fallback={null}>
          <ShareLink {...props} />
        </Suspense>
      </div>
      <Suspense fallback={<h1 className="sr-only">Richiesta</h1>}>
        <Title session={props.session} />
      </Suspense>
      <Suspense fallback={<ConversationSkeleton />}>
        <Conversation {...props} />
      </Suspense>
    </ThreadColumn>
  )
}

const Conversation = async ({ id, query, session }: ThreadPanelProps) => {
  const { space, actor, viewer } = await session()
  const [thread, people, identities] = await Promise.all([sharedThread(actor, viewer, id, query.after), actor.people(), actor.identities()])
  if (!thread) {
    notFound()
  }
  const { root, task, replies, history, progress, more } = thread
  const here = { preview: viewer.preview, ...query.filters }
  const present = new Map(people.map((person) => [person.handle, person]))
  const named = nameDirectory(people, identities)
  const internal = query.internal && viewer.canDiscuss
  const reviewed = query.fromInside && viewer.canDiscuss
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
        <p className="text-muted-foreground mb-4 text-[13px] font-medium">Condiviso · {space.name}</p>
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
          {more !== null && (
            <Link className={`m-5 ${link}`} href={sharedThreadPath(space.path, root.id, { ...here, after: more })}>
              Altre risposte <ArrowRight size={14} />
            </Link>
          )}
        </Panel>
      )}
      {viewer.person && (
        <>
          {more === null && <MarkSeen space={space.path} thread={root.id} revision={thread.revision} />}
          {viewer.canDiscuss && (
            <div className="flex justify-end">
              <Link href={sharedThreadPath(space.path, root.id, { ...here, internal: !internal })} scroll={false} className="button small">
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

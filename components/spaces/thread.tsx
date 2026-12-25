import type { MessageView } from '@vercel/board'
import { ArrowLeft, ArrowRight, LockKeyhole, MessageSquare } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'

import { spaceSession } from '@/app/spazi/[space]/space'
import { Skeleton } from '@/components/skeleton'
import { handleOf } from '@/lib/board/actors'
import { actorLabel } from '@/lib/mentions'
import { agentMentions, nameDirectory } from '@/lib/spaces/directory'
import { discussionChannels } from '@/lib/spaces/discussions'
import { sharedThreadPath, spacePath } from '@/lib/spaces/routes'
import type { SpaceQuery } from '@/lib/spaces/routes'
import { sharedThread } from '@/lib/spaces/thread'

import { Bubble } from './bubble'
import { InternalComposer } from './composer/internal'
import { ReplyComposer } from './composer/reply'
import { CopyLink } from './copy-link'
import { DecisionCard, DecisionHistory } from './decision'
import { CONVERSATION, ThreadColumn, link, Panel } from './layouts'
import { MarkSeen } from './mark-seen'
import { RequestPanel } from './request-panel'
import { ConversationSkeleton } from './skeletons'

interface ThreadPanelProps {
  path: string
  id: string
  query: SpaceQuery
}

export const ThreadPanel = ({ path, id, query }: ThreadPanelProps) => {
  const session = spaceSession(path, query.preview, id)
  return (
    <ThreadColumn>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={spacePath(path, { preview: query.preview, ...query.filters })} className={link}>
          <ArrowLeft size={17} />
          Richieste
        </Link>
        <Suspense fallback={null}>{session.then(({ me }) => me && <CopyLink path={sharedThreadPath(path, id)} />)}</Suspense>
      </div>
      <Suspense fallback={<h1 className="sr-only">Richiesta</h1>}>
        {session.then(({ space }) => (
          <h1 className="sr-only">Richiesta in {space.name}</h1>
        ))}
      </Suspense>
      <Suspense fallback={<ConversationSkeleton />}>
        <Conversation path={path} id={id} query={query} />
      </Suspense>
    </ThreadColumn>
  )
}

const Conversation = async ({ path, id, query }: ThreadPanelProps) => {
  const { space, actor, me } = await spaceSession(path, query.preview, id)
  const [thread, people, identities] = await Promise.all([sharedThread(actor, me, id, query.after), actor.people(), actor.identities()])
  if (!thread) {
    notFound()
  }
  const { root, task, replies, history, progress, more } = thread
  const here = { preview: me === null, ...query.filters }
  const present = new Map(people.map((person) => [person.handle, person]))
  const named = nameDirectory(people, identities)
  const team = space.side === 'team'
  const internal = query.internal && team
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
      {me && (
        <>
          {more === null && <MarkSeen space={space.path} thread={root.id} revision={thread.revision} />}
          {team && (
            <div className="flex justify-end">
              <Link href={sharedThreadPath(space.path, root.id, { ...here, internal: !internal })} scroll={false} className="button small">
                {internal ? <MessageSquare /> : <LockKeyhole />}
                {internal ? 'Torna alla risposta condivisa' : 'Discuti in Interno'}
              </Link>
            </div>
          )}
          {internal ? (
            <Suspense fallback={<Skeleton className="h-64 rounded-2xl" />}>
              {discussionChannels(actor).then((channels) => (
                <InternalComposer channels={channels} thread={root.id} space={space.path} writer={me.handle} />
              ))}
            </Suspense>
          ) : (
            <ReplyComposer
              reviewed={query.fromInside && team}
              thread={root.id}
              space={space}
              writer={me.handle}
              recipients={people.filter((person) => person.canWrite)}
            />
          )}
        </>
      )}
    </>
  )
}

import type { MessageView } from '@vercel/board'
import { ArrowLeft, ArrowRight, LockKeyhole, MessageSquare } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import type { ComponentProps } from 'react'

import type { SpaceRoute } from '@/app/spazi/[space]/space'
import { spaceSession } from '@/app/spazi/[space]/space'
import { Skeleton } from '@/components/skeleton'
import { Avatar } from '@/components/ui/avatar'
import { MessageBody } from '@/components/ui/message-body'
import { MessageAttachments, ReactionLabel } from '@/components/ui/message-parts'
import { handleOf } from '@/lib/board/actors'
import { internalAccess, listChannels } from '@/lib/channels/directory'
import { formatDate } from '@/lib/dates'
import { actorLabel, viaPerson } from '@/lib/mentions'
import { directoryOf } from '@/lib/spaces/directory'
import { RESULT_LABEL } from '@/lib/spaces/expected-result'
import { sideTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { sharedThreadPath, spacePath } from '@/lib/spaces/routes'
import { sharedThread } from '@/lib/spaces/thread'

import { InternalComposer, ReplyComposer } from './composer/composers'
import { CopyLink } from './copy-link'
import { DecisionCard, DecisionHistory } from './decision'
import { ThreadColumn, link, Panel, ROOMY } from './layouts'
import { MarkSeen } from './mark-seen'
import { RequestPanel } from './request-panel'
import { ConversationSkeleton } from './skeletons'

export const ThreadPanel = (route: SpaceRoute) => {
  const { path, thread, query } = route
  const session = spaceSession(path, query.preview, thread)
  return (
    <ThreadColumn>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={spacePath(path, { preview: query.preview, ...query.filters })} className={link}>
          <ArrowLeft size={17} />
          Richieste
        </Link>
        <Suspense fallback={null}>{session.then(({ me }) => me && <CopyLink path={sharedThreadPath(path, thread)} />)}</Suspense>
      </div>
      <Suspense fallback={<h1 className="sr-only">Richiesta</h1>}>
        {session.then(({ space }) => (
          <h1 className="sr-only">Richiesta in {space.name}</h1>
        ))}
      </Suspense>
      <Suspense fallback={<ConversationSkeleton />}>
        <Conversation {...route} />
      </Suspense>
    </ThreadColumn>
  )
}

interface BubbleProps extends Awaited<ReturnType<typeof directoryOf>> {
  message: MessageView
  space: Space
}

const Bubble = ({ message, space, named, readable }: BubbleProps) => {
  const author = named(handleOf(message))
  const expected = message.labels[RESULT_LABEL]
  return (
    <article className="flex min-w-0 items-start gap-3">
      <Avatar {...author} />
      <div className="min-w-0 flex-1">
        <div className="text-muted-foreground mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]">
          <strong className="text-foreground text-[15px] font-semibold">{author.name}</strong>
          {author.via !== undefined && <span className="rounded bg-violet-50 px-1.5 text-violet-800">Agente {viaPerson(author.via)}</span>}
          <span>{author.side ? sideTitle(author.side, space.name) : 'Non più attivo'}</span>
          <time dateTime={message.createdAt} className="text-xs">
            {formatDate(message.createdAt)}
          </time>
        </div>
        <div className="text-[15px] leading-relaxed">
          <MessageBody text={readable(message.text)} />
        </div>
        {expected && (
          <p className="mt-2 text-sm">
            <strong>Risultato atteso</strong> · {expected}
          </p>
        )}
        <MessageAttachments message={message.id} files={message.attachments} space={space.path} />
        <div className="flex flex-wrap gap-1">
          {Object.entries(message.reactions)
            .filter(([, actors]) => actors.length)
            .map(([emoji, actors]) => (
              <span className="bg-muted mt-1 inline-flex items-center gap-1 rounded-full px-2 text-xs" key={emoji}>
                <ReactionLabel emoji={emoji} count={actors.length} />
              </span>
            ))}
        </div>
      </div>
    </article>
  )
}

type InternalDiscussionProps = Omit<ComponentProps<typeof InternalComposer>, 'channels'> & { userId: string }

const InternalDiscussion = async ({ userId, ...composer }: InternalDiscussionProps) => {
  const channels = await listChannels(await internalAccess(userId))
  return <InternalComposer {...composer} channels={channels} />
}

const Conversation = async ({ path, thread: id, query }: SpaceRoute) => {
  const { space, actor, me } = await spaceSession(path, query.preview, id)
  const [thread, people, identities] = await Promise.all([sharedThread(actor, me, id, query.after), actor.people(), actor.identities()])
  if (!thread) {
    notFound()
  }
  const { root, replies, history, progress, more } = thread
  const here = { preview: me === null, ...query.filters }
  const directory = await directoryOf(people, identities)
  const team = space.side === 'team'
  const internal = query.internal && team
  const [record] = history
  const { state, phase } = progress
  return (
    <>
      <Panel className={ROOMY}>
        <p className="text-muted-foreground mb-4 text-[13px] font-medium">Condiviso · {space.name}</p>
        <Bubble message={root} space={space} {...directory} />
        <RequestPanel space={space} thread={thread} people={people} />
      </Panel>
      {phase && (state === 'blocked' || phase === 'answered') && (
        <DecisionCard {...progress} phase={phase} space={space} record={record} who={actorLabel(directory.named(record.requestedBy))} />
      )}
      {history.some((row) => row !== record || row.status !== 'waiting' || state !== 'blocked') && <DecisionHistory history={history} />}
      {replies.length > 0 && (
        <Panel className="divide-y">
          {replies.map((message) => (
            <div className="p-5 sm:px-6" key={message.id}>
              <Bubble message={message} space={space} {...directory} />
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
              <InternalDiscussion userId={me.userId} thread={root.id} space={space.path} writer={me.handle} />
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

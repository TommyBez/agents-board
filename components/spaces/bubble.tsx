import type { MessageView } from '@vercel/board'

import { Avatar } from '@/components/ui/avatar'
import { MessageBody } from '@/components/ui/message-body'
import { MessageAttachments, ReactionLabel } from '@/components/ui/message-parts'
import { handleOf } from '@/lib/board/actors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { formatDate } from '@/lib/dates'
import { viaPerson } from '@/lib/mentions'
import { expectedResult } from '@/lib/spaces/expected-result'
import { sideTitle } from '@/lib/spaces/model'
import type { Participant, SpaceIntro } from '@/lib/spaces/model'
import type { NamedActor } from '@/lib/types'

interface BubbleProps {
  message: MessageView
  space: SpaceIntro
  people: Participant[]
  named: (handle: string) => NamedActor
  mentions: Map<string, string>
}

export const Bubble = ({ message, space, people, named, mentions }: BubbleProps) => {
  const handle = handleOf(message)
  const author = named(handle)
  const person = people.find((participant) => participant.handle === handle)
  const expected = expectedResult(message)
  return (
    <article className="flex min-w-0 items-start gap-3">
      <Avatar {...author} />
      <div className="min-w-0 flex-1">
        <div className="text-muted-foreground mb-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]">
          <strong className="text-foreground text-[15px] font-semibold">{author.name}</strong>
          {author.via !== undefined && <span className="rounded bg-violet-50 px-1.5 text-violet-800">Agente {viaPerson(author.via)}</span>}
          {person ? <span>{sideTitle(person.side, space.name)}</span> : <span>Non più attivo</span>}
          <time dateTime={message.createdAt} className="text-xs">
            {formatDate(new Date(message.createdAt))}
          </time>
        </div>
        <div className="text-[15px] leading-relaxed">
          <MessageBody text={mentionsAsHandles(message.text, mentions)} />
        </div>
        {expected && !expected.inBody && (
          <p className="mt-2 text-sm">
            <strong>Risultato atteso</strong> · {expected.text}
          </p>
        )}
        <MessageAttachments
          message={message.id}
          files={message.attachments.map(({ id, name, size }) => ({ id, name, size }))}
          space={space.path}
        />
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

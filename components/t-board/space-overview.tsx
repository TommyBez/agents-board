import 'server-only'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Avatar } from '@/components/ui/avatar'
import { body, Panel, subheading } from '@/components/ui/panel'
import { nameVia } from '@/lib/mentions'
import { snippet } from '@/lib/messages/snippet'
import type { SessionMember } from '@/lib/session'
import { spaceTitle } from '@/lib/spaces/model'
import type { SpaceOption } from '@/lib/spaces/model'
import { overview } from '@/lib/spaces/overview'
import type { MessageRow, TaskRow } from '@/lib/spaces/overview'
import { workPath } from '@/lib/spaces/routes'

import { LocalDateTime } from './local-date-time'
import { TaskPerson } from './task-card'
import { TaskStateBadge } from './task-state-badge'

const GROUP_LIMIT = 20
const ROW = 'group hover:bg-sidebar flex flex-col gap-1.5 px-5 py-3.5 sm:px-6'
const TITLE = 'group-hover:text-primary line-clamp-2 text-[15px] leading-snug font-medium'
const DETAILS = 'text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px]'

const Place = ({ space, channel }: { space: SpaceOption; channel: string }) => (
  <span className="text-muted-foreground text-[13px]">
    <span className="text-primary font-semibold">{spaceTitle(space)}</span> · #{channel}
  </span>
)

const taskRow = ({ space, task, title, href }: TaskRow) => (
  <li key={task.id}>
    <Link href={href} className={ROW}>
      <Place space={space} channel={task.channel} />
      <span className={TITLE}>{snippet(title)}</span>
      <span className={DETAILS}>
        <TaskStateBadge {...task} />
        <TaskPerson task={task} />
      </span>
    </Link>
  </li>
)

const messageRow = ({ space, channel, author, text, at, href }: MessageRow) => (
  <li key={href}>
    <Link href={href} className={ROW}>
      <Place space={space} channel={channel} />
      <span className={TITLE}>{snippet(text) || 'Messaggio rimosso'}</span>
      <span className={DETAILS}>
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Avatar {...author} size="xs" />
          <span className="truncate">{nameVia(author)}</span>
        </span>
        <LocalDateTime value={at} />
      </span>
    </Link>
  </li>
)

interface RowsProps {
  rows: ReactNode[]
  more?: boolean
}

const Rows = ({ rows, more = false }: RowsProps) => {
  const hidden = rows.length - GROUP_LIMIT
  return (
    <>
      <ul className="divide-y">{rows.slice(0, GROUP_LIMIT)}</ul>
      {hidden > 0 && (
        <details className="group border-t">
          <summary className="text-primary cursor-pointer px-5 py-3 text-sm font-medium sm:px-6">
            <span className="group-open:hidden">{hidden === 1 ? 'Mostra un altro' : `Mostra altri ${hidden}`}</span>
            <span className="hidden group-open:inline">Mostra meno</span>
          </summary>
          <ul className="divide-y border-t">{rows.slice(GROUP_LIMIT)}</ul>
          {more && <p className="text-muted-foreground px-5 py-3 text-sm sm:px-6">Mostrati i primi {rows.length} messaggi.</p>}
        </details>
      )}
    </>
  )
}

const Group = ({ title, ...list }: RowsProps & { title: string }) =>
  list.rows.length > 0 && (
    <section aria-label={title} className="border-t">
      <h3 className="px-5 pt-4 pb-1 text-sm font-semibold sm:px-6">{title}</h3>
      <Rows {...list} />
    </section>
  )

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <Panel className="overflow-hidden">
    <h2 className={`${subheading} px-5 py-4 sm:px-6`}>{title}</h2>
    {children}
  </Panel>
)

export const SpaceOverview = async ({ me }: { me: SessionMember }) => {
  const { waiting, unread, assigned, created, follow, partial } = await overview(me)
  const mine = waiting.length + unread.rows.length + assigned.length + created.length
  return (
    <>
      {mine > 0 && (
        <Section title="Per te">
          <Group title="Aspettano te" rows={waiting.map(taskRow)} />
          <Group title="Da leggere" rows={unread.rows.map(messageRow)} more={unread.more} />
          <Group title="Assegnati a te" rows={assigned.map(taskRow)} />
          <Group title="Creati da te" rows={created.map(taskRow)} />
        </Section>
      )}
      {follow.length > 0 && (
        <Section title="Da seguire">
          <div className="border-t">
            <Rows rows={follow.map(taskRow)} />
          </div>
        </Section>
      )}
      {partial.map((space) => (
        <p key={space.id} className={body}>
          {spaceTitle(space)} ha troppi canali per mostrare qui i suoi task.{' '}
          <Link href={workPath(space.path)} className="text-primary font-medium underline underline-offset-4">
            Apri Il mio lavoro in quello spazio
          </Link>
          .
        </p>
      ))}
      {mine + follow.length + partial.length === 0 && (
        <Panel className="p-5 sm:p-6">
          <p className={body}>Tutto in pari.</p>
        </Panel>
      )}
    </>
  )
}

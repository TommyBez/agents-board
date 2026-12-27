import { CalendarDays, Folder } from 'lucide-react'

import { Avatar } from '@/components/ui/avatar'
import { projectPath } from '@/lib/spaces/routes'
import { progressOf } from '@/lib/tasks/overview'
import type { projectsOf } from '@/lib/tasks/overview'
import type { ChatTask } from '@/lib/types'
import { cn } from '@/lib/utils'

import { useDates } from './dates'
import { IntentLink } from './sidebar-nav'
import { useSpace } from './use-space'

export type ProjectOverview = ReturnType<typeof projectsOf>[number]

export const ProjectCards = ({ projects }: { projects: ProjectOverview[] }) => (
  <section aria-label="Progetti" className="grid gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
    {projects.map((project) => (
      <ProjectCard key={project.name} project={project} />
    ))}
  </section>
)

const ProjectCard = ({ project: { name, total, done, progress, blocked, nextDue } }: { project: ProjectOverview }) => {
  const space = useSpace()
  const { today, dueDay } = useDates()
  return (
    <IntentLink
      className={cn(
        'bg-card block min-w-0 space-y-3 rounded-xl border p-4 text-left shadow-[0_1px_3px_#16214308]',
        'hover:border-primary/35 hover:bg-accent/20'
      )}
      href={projectPath(space, name)}
    >
      <span className="flex items-center gap-2 text-[15px] font-semibold">
        <Folder size={17} className="text-primary shrink-0" />
        <span className="truncate">{name}</span>
        <span className="text-muted-foreground ml-auto text-[13px] font-medium tabular-nums">{progress}%</span>
      </span>
      <span className="bg-muted block h-1.5 overflow-hidden rounded-full">
        <span className="bg-primary block h-full rounded-full transition-[width]" style={{ width: `${progress}%` }} />
      </span>
      <span className="text-muted-foreground flex items-center gap-2 text-[12px]">
        <span>
          {done} di {total} completati
        </span>
        {blocked > 0 ? (
          <span className="text-destructive ml-auto font-medium">{blocked} da verificare</span>
        ) : (
          nextDue && (
            <time
              dateTime={nextDue}
              title="Prossima scadenza"
              className={cn('ml-auto inline-flex items-center gap-1', nextDue < (today ?? '') && 'text-destructive font-medium')}
            >
              <CalendarDays size={13} />
              {dueDay(nextDue)}
            </time>
          )
        )}
      </span>
    </IntentLink>
  )
}

export const ProjectStatus = ({ items, partial }: { items: ChatTask[]; partial: boolean }) => {
  const { done, total, blocked, progress } = progressOf(items)
  const people = [
    ...new Map(
      items.flatMap(({ workingBy, assignee }) => {
        const person = workingBy ?? assignee
        return person ? [[person.handle, person] as const] : []
      })
    ).values(),
  ]
  return (
    <div className="flex items-center gap-5">
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px]">
          <span className="font-medium tabular-nums">
            {done} di {total} completati{partial && ' · parziale'}
          </span>
          {blocked > 0 && <span className="text-destructive font-medium">{blocked} da verificare</span>}
          <span className="text-muted-foreground ml-auto font-medium tabular-nums">{progress}%</span>
        </div>
        <div className="relative">
          <progress className="sr-only" aria-label="Avanzamento" value={progress} max={100} />
          <div className="bg-muted h-1.5 rounded-full" aria-hidden>
            <div
              className={cn('h-full rounded-full transition-[width]', progress === 100 ? 'bg-emerald-500' : 'bg-primary')}
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      </div>
      {people.length > 0 && (
        <div className="hidden shrink-0 -space-x-1.5 @md:flex">
          {people.slice(0, 5).map((person) => (
            <span key={person.handle} title={`@${person.handle}`}>
              <Avatar {...person} size="sm" className="ring-2 ring-white" />
            </span>
          ))}
          {people.length > 5 && (
            <span className="bg-muted grid size-6 place-items-center rounded-full text-xs ring-2 ring-white">+{people.length - 5}</span>
          )}
        </div>
      )}
    </div>
  )
}

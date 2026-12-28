import { CalendarDays, ChevronRight, Folder } from 'lucide-react'
import { useId } from 'react'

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

export const ProjectCards = ({ projects }: { projects: ProjectOverview[] }) => {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <div className="flex items-baseline gap-2">
        <h2 id={headingId} className="text-[15px] font-semibold tracking-[-.015em]">
          Progetti
        </h2>
        <span className="text-muted-foreground text-xs font-medium tabular-nums">{projects.length}</span>
      </div>
      <div className="grid gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
        {projects.map((project) => (
          <ProjectCard key={project.name} project={project} />
        ))}
      </div>
    </section>
  )
}

const ProjectCard = ({ project: { name, total, done, progress, blocked, nextDue } }: { project: ProjectOverview }) => {
  const space = useSpace()
  const { today, dueDay } = useDates()
  return (
    <IntentLink
      className={cn(
        'group bg-card block min-w-0 space-y-3 rounded-xl border p-4 text-left shadow-[0_1px_3px_#16214308]',
        'hover:border-primary/35 hover:bg-accent/20'
      )}
      href={projectPath(space, name)}
    >
      <span className="flex items-center gap-2 text-[15px] font-semibold">
        <Folder size={17} className="text-primary shrink-0" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <ChevronRight
          size={15}
          aria-hidden
          className="text-muted-foreground group-hover:text-primary shrink-0 transition-transform group-hover:translate-x-0.5"
        />
      </span>
      <span className="bg-muted block h-1.5 overflow-hidden rounded-full">
        <span
          className={cn('block h-full rounded-full transition-[width]', progress === 100 ? 'bg-emerald-500' : 'bg-primary')}
          style={{ width: `${progress}%` }}
        />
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

export const ProjectStatus = ({ items }: { items: ChatTask[] }) => {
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
            {done} di {total} completati
          </span>
          {blocked > 0 && <span className="text-destructive font-medium">{blocked} da verificare</span>}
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

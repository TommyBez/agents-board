import { CalendarClock, FolderKanban, Inbox, KeyRound, ListChecks, UsersRound } from 'lucide-react'

import { inboxPath, peoplePath, projectsPath, scheduledPath, workPath } from '@/lib/spaces/routes'

export const PAGES = {
  inbox: { title: 'Inbox', icon: Inbox },
  work: { title: 'My work', icon: ListChecks },
  projects: { title: 'Projects', icon: FolderKanban },
  scheduled: { title: 'Scheduled', icon: CalendarClock },
  people: { title: 'People and agents', icon: UsersRound },
  access: { title: 'Access', icon: KeyRound },
}

export const destinations = (space: string, readOnly: boolean) => {
  const projects = { key: 'projects', href: projectsPath(space), ...PAGES.projects }
  const people = { key: 'people', href: peoplePath(space), ...PAGES.people }
  return readOnly
    ? [projects, people]
    : [
        { key: 'inbox', href: inboxPath(space, 'all'), ...PAGES.inbox },
        { key: 'work', href: workPath(space), ...PAGES.work },
        projects,
        { key: 'scheduled', href: scheduledPath(space), ...PAGES.scheduled },
        people,
      ]
}

export const within = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`)

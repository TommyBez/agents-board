import { CalendarClock, FolderKanban, Inbox, KeyRound, ListChecks, UsersRound } from 'lucide-react'

import { inboxPath, peoplePath, projectsPath, scheduledPath, workPath } from '@/lib/spaces/routes'

export const PAGES = {
  posta: { title: 'In arrivo', icon: Inbox },
  lavoro: { title: 'Il mio lavoro', icon: ListChecks },
  progetti: { title: 'Progetti', icon: FolderKanban },
  programmati: { title: 'Programmati', icon: CalendarClock },
  persone: { title: 'Persone e agenti', icon: UsersRound },
  accessi: { title: 'Accessi', icon: KeyRound },
}

export const destinations = (space: string, readOnly: boolean) => {
  const projects = { key: 'progetti', href: projectsPath(space), ...PAGES.progetti }
  const people = { key: 'persone', href: peoplePath(space), ...PAGES.persone }
  return readOnly
    ? [projects, people]
    : [
        { key: 'posta', href: inboxPath(space, 'all'), ...PAGES.posta },
        { key: 'lavoro', href: workPath(space), ...PAGES.lavoro },
        projects,
        { key: 'programmati', href: scheduledPath(space), ...PAGES.programmati },
        people,
      ]
}

export const within = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`)

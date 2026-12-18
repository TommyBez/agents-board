import { CalendarClock, FolderKanban, Inbox, ListChecks } from 'lucide-react'
import { INBOX_PATHS, PROJECTS_PATH, SCHEDULED_PATH, WORK_PATH } from '@/lib/channels/routes'

export const PAGES = {
  posta: { title: 'In arrivo', icon: Inbox, href: INBOX_PATHS.all },
  lavoro: { title: 'Il mio lavoro', icon: ListChecks, href: WORK_PATH },
  progetti: { title: 'Progetti', icon: FolderKanban, href: PROJECTS_PATH },
  programmati: { title: 'Programmati', icon: CalendarClock, href: SCHEDULED_PATH },
}

export const DESTINATIONS = Object.entries(PAGES).map(([key, page]) => ({ key, ...page }))

export function within(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + '/')
}

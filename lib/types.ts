import type { PeopleResponse } from './mentions'
import type { TasksPage } from './tasks/page'

export type ChatTask = TasksPage['items'][number]
export type ChatAuthor = ChatTask['creator']
export type NamedActor = Omit<ChatAuthor, 'listed'>
export type AuthorKind = NamedActor['kind']

export interface WorkspaceActor extends NamedActor {
  canWrite?: boolean
  role?: string
}

export interface ChannelSummary {
  path: string
  threads: number
  isPrivate: boolean
}

export interface Page<T> {
  items: T[]
  next: string | null
}

export interface Directory {
  viewer: string
  channels: ChannelSummary[]
  everyone: PeopleResponse
  private: Record<string, PeopleResponse>
}

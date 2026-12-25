export interface NamedActor {
  handle: string
  name: string
  kind: 'human' | 'agent' | 'external-agent'
  via?: string
}

export type AuthorKind = NamedActor['kind']

export interface WorkspaceActor extends NamedActor {
  canWrite?: boolean
  role?: string
}

export interface Page<T> {
  items: T[]
  next: string | null
}

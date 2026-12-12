'use client'

import { use, useState } from 'react'
import { ListPlus, MessageSquarePlus, Search } from 'lucide-react'
import { rankActors } from '@/lib/mentions'
import type { WorkspaceActor } from '@/lib/types'
import { AuthorAvatar } from './author'
import { useEnvironment } from './environment'
import { useRoute } from './navigation'
import { useOverlays, type PeopleScope } from './overlays'
import { ErrorNote, Loading, Modal } from './ui'
import { usePeople, WorkspaceDirectory } from './workspace-data'

export function PeopleDialog({ scope, onClose }: { scope: PeopleScope; onClose: () => void }) {
  const { viewer } = useEnvironment()
  const { channel, go } = useRoute()
  const { create, writeTo } = useOverlays()
  const directory = use(WorkspaceDirectory)
  const [query, setQuery] = useState('')
  const scoped = scope === 'channel'
  const { data: members, isLoading, error } = usePeople(scoped ? channel : null)
  const title = scoped ? `In #${channel}` : scope === 'agents' ? 'Agenti' : 'Persone'
  // Channel membership is authoritative here, even if the global directory is cached.
  const actors: WorkspaceActor[] | undefined = scoped
    ? members && [...members.people, ...members.agents]
    : directory?.actors.filter((actor) => (actor.kind === 'human') === (scope === 'people'))
  const results = actors && rankActors(actors, query)

  function view(actor: WorkspaceActor) {
    onClose()
    go('progetti', { actor: actor.handle })
  }

  return (
    <Modal title={title} onClose={onClose} className="max-h-[min(82dvh,670px)] max-w-[500px]">
      <div className="flex shrink-0 items-center gap-2.5 border-b px-4 sm:px-5">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          type="search"
          autoFocus
          maxLength={100}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Cerca partecipanti"
          placeholder="Nome o @utente"
          className="h-12 min-w-0 flex-1 text-[16px] outline-none focus-visible:outline-none"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && results?.[0]) view(results[0])
          }}
        />
        <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
          {results?.length}
          <span className="sr-only"> risultati</span>
        </span>
      </div>
      <div className="scroll-pane p-2">
        {isLoading ? (
          <Loading />
        ) : error || !results ? (
          <ErrorNote error="Elenco non disponibile." />
        ) : !results.length ? (
          <p className="subtle p-5 text-center">Nessun risultato</p>
        ) : (
          <ul aria-label={title} className="divide-y divide-border/70">
            {results.map((actor) => (
              <li key={actor.handle} className="flex min-w-0 items-center gap-0.5 py-1 pr-1 sm:gap-1">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-muted sm:px-3"
                  title={`Task di @${actor.handle}`}
                  onClick={() => view(actor)}
                >
                  <AuthorAvatar {...actor} />
                  <span className="min-w-0">
                    <span className="sr-only">Task di </span>
                    <span className="block truncate text-sm font-medium">{actor.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      @{actor.handle}
                      {actor.canWrite === false && ' · Sola lettura'}
                    </span>
                  </span>
                </button>
                {actor.handle !== viewer && (
                  <button
                    type="button"
                    className="icon-btn size-10"
                    title={`Scrivi a @${actor.handle}`}
                    aria-label={`Scrivi a @${actor.handle}`}
                    onClick={() => writeTo(actor)}
                  >
                    <MessageSquarePlus />
                  </button>
                )}
                {actor.canWrite !== false && (
                  <button
                    type="button"
                    className="icon-btn size-10"
                    title={`Nuovo task per @${actor.handle}`}
                    aria-label={`Nuovo task per @${actor.handle}`}
                    onClick={() => create({ channel, assignee: actor.handle })}
                  >
                    <ListPlus />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}

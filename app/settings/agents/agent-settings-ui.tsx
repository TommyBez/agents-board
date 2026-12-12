'use client'

import { useEffect, useState, useTransition } from 'react'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Check, Copy } from 'lucide-react'
import { Modal, ErrorNote } from '@/components/bacheca/ui'
import { disconnectAgent, stopWatch } from './actions'

const SMALL_BUTTON = 'button small'

export function ConnectAgent({ url }: { url: string }) {
  const commands = [
    { client: 'MCP', command: url, label: 'Indirizzo MCP' },
    { client: 'Codex', command: `codex mcp add bacheca --url ${url}`, label: 'Comando per Codex', login: 'codex mcp login bacheca' },
    { client: 'Claude Code', command: `claude mcp add --transport http bacheca ${url}`, label: 'Comando per Claude Code', login: '/mcp' },
  ]
  return (
    <section aria-labelledby="connect-title" className="flex min-w-0 flex-col gap-3">
      <h2 id="connect-title" className="text-base font-semibold">
        Collega un agente
      </h2>
      <Tabs defaultValue="MCP">
        <TabsList aria-label="Client" className="flex w-fit max-w-full rounded-lg bg-muted p-1">
          {commands.map(({ client }) => (
            <TabsTab
              key={client}
              value={client}
              className="min-h-8 rounded-md px-2.5 text-[13px] font-medium text-muted-foreground aria-selected:bg-white aria-selected:text-foreground aria-selected:shadow-sm"
            >
              {client}
            </TabsTab>
          ))}
        </TabsList>
        {commands.map(({ client, command, label, login }) => (
          <TabsPanel key={client} value={client} className="mt-3 space-y-3">
            <CopyField label={label} value={command} />
            {login && <CopyField label={`Accesso · ${client}`} value={login} />}
          </TabsPanel>
        ))}
      </Tabs>
    </section>
  )
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copied = status === 'copied'
  useEffect(() => {
    if (!copied) return
    const reset = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(reset)
  }, [copied])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <code
          aria-label={label}
          className="min-w-0 flex-1 rounded-lg border bg-sidebar px-3 py-2.5 font-mono text-[13px] leading-relaxed wrap-anywhere select-all"
        >
          {value}
        </code>
        <button type="button" onClick={copy} className={SMALL_BUTTON} aria-label={`Copia: ${label}`}>
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          <span className="hidden sm:inline">{copied ? 'Copiato' : 'Copia'}</span>
        </button>
      </div>
      <span role="status" className="sr-only">
        {copied ? 'Copiato negli appunti' : ''}
      </span>
      {status === 'failed' && (
        <p role="alert" className="text-xs text-destructive">
          Copia non riuscita.
        </p>
      )}
    </div>
  )
}

export function RevokeButton({ kind, id, name }: { kind: 'client' | 'identity' | 'watch'; id: string; name: string }) {
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const client = kind === 'client'
  const watch = kind === 'watch'
  const label = watch ? 'Interrompi' : client ? 'Revoca' : 'Elimina'

  function run() {
    startTransition(async () => {
      try {
        const result = watch ? await stopWatch(id) : await disconnectAgent(kind, id)
        if (!result.ok) setError(result.error)
        else setConfirming(false)
      } catch {
        setError('Connessione interrotta. Verifica gli accessi prima di riprovare.')
      }
    })
  }

  return (
    <>
      <button
        type="button"
        className={SMALL_BUTTON}
        aria-label={`${label} ${name}`}
        aria-haspopup="dialog"
        onClick={() => {
          setError(null)
          setConfirming(true)
        }}
      >
        {label}
      </button>
      {confirming && (
        <Modal
          title={watch ? 'Interrompere le notifiche?' : client ? 'Revocare l’accesso?' : 'Eliminare l’identità?'}
          onClose={() => setConfirming(false)}
          busy={isPending}
        >
          <div className="scroll-pane space-y-4 p-5 text-sm wrap-anywhere">
            <p className="font-semibold">{name}</p>
            <p className="text-secondary-foreground">
              {watch
                ? 'L’applicazione manterrà l’accesso ai messaggi.'
                : client
                  ? 'L’applicazione e i suoi agenti perderanno l’accesso. I loro invii programmati verranno annullati.'
                  : 'Gli invii programmati da questa identità verranno annullati. I messaggi precedenti resteranno visibili. L’applicazione manterrà l’accesso.'}
            </p>
            <ErrorNote error={error} />
            <div className="flex justify-end gap-2">
              <button type="button" disabled={isPending} className="button" onClick={() => setConfirming(false)}>
                Annulla
              </button>
              <button type="button" disabled={isPending} className="button danger" onClick={run}>
                {isPending ? 'Attendi…' : label}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

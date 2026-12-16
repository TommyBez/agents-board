'use client'

import { useEffect, useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Check, ChevronDown, Copy, Monitor, RefreshCw } from 'lucide-react'
import { ConfirmDialog, useAction } from '@/components/t-board/ui'
import type { AccountResult } from '@/lib/accounts/forms'

const SMALL_BUTTON = 'button small'

interface ConnectionProps {
  url: string
  destination?: string
  resumeUrl?: string
  server: string
  hasClients: boolean
  lastContact: string | null
}

export function ConnectAgent({ url, server, hasClients, lastContact, destination, resumeUrl }: ConnectionProps) {
  const router = useRouter()
  const [refreshing, refresh] = useTransition()
  const [checked, setChecked] = useState(false)
  const awaitingFirstCall = hasClients && !lastContact

  useEffect(() => {
    if (lastContact) return
    const checkOnReturn = () => refresh(() => router.refresh())
    window.addEventListener('focus', checkOnReturn)
    return () => window.removeEventListener('focus', checkOnReturn)
  }, [lastContact, refresh, router])

  const commands = [
    {
      client: 'MCP',
      command: url,
      label: 'Indirizzo MCP',
      add: 'Server remoto · HTTP',
      authorize: 'Connetti dall’app',
    },
    {
      client: 'Codex',
      command: `codex mcp add ${server} --url ${url}`,
      label: 'Comando per Codex',
      add: 'Aggiungi da terminale',
      authorize: 'Accedi da terminale',
      login: `codex mcp login ${server}`,
    },
    {
      client: 'Claude Code',
      command: `claude mcp add --transport http ${server} ${url}`,
      label: 'Comando per Claude Code',
      add: 'Aggiungi da terminale',
      authorize: `In Claude Code scegli ${server}`,
      login: '/mcp',
    },
  ]
  return (
    <section aria-label="Collegamento" className="flex min-w-0 flex-col gap-3">
      <details open={!hasClients} className="group/setup">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded text-base font-semibold focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          {awaitingFirstCall ? 'Configurazione' : hasClients ? 'Collega un altro agente' : 'Collega il tuo primo agente'}
          <ChevronDown className="size-4 shrink-0 group-open/setup:rotate-180" aria-hidden />
        </summary>
        <div className="mt-3 flex min-w-0 flex-col gap-4 text-sm leading-relaxed">
          {destination && resumeUrl && (
            <details className="group/resume rounded-lg border px-3">
              <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 font-medium text-primary [&::-webkit-details-marker]:hidden">
                <Monitor aria-hidden className="size-4" /> Continua dal computer
                <ChevronDown aria-hidden className="ml-auto size-4 group-open/resume:rotate-180" />
              </summary>
              <div className="pb-2">
                <CopyField label="Pagina per il computer" value={resumeUrl} />
              </div>
            </details>
          )}
          <Tabs defaultValue="MCP">
            <TabsList aria-label="Applicazione" className="flex w-fit max-w-full rounded-lg bg-muted p-1">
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
            {commands.map(({ client, command, label, login, add, authorize }) => (
              <TabsPanel key={client} value={client} className="mt-4 space-y-2.5">
                <h2 className="font-semibold">1. {add}</h2>
                <CopyField label={label} value={command} />
                <h2 className="mt-4 wrap-anywhere font-semibold">2. {authorize}</h2>
                {login && <CopyField label={`Accesso · ${client}`} value={login} />}
              </TabsPanel>
            ))}
          </Tabs>
          {lastContact && <FirstCall destination={destination} />}
        </div>
      </details>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sidebar p-3">
        <div role="status" className="min-w-0 flex-1 basis-36 text-sm leading-relaxed wrap-anywhere">
          <p className="font-medium">
            {lastContact
              ? 'Ultimo contatto'
              : hasClients
                ? 'Applicazione autorizzata'
                : checked && !refreshing
                  ? 'Nessun accesso rilevato'
                  : 'In attesa di autorizzazione'}
          </p>
          {lastContact && <p className="text-muted-foreground">{lastContact}</p>}
        </div>
        <button
          type="button"
          className={SMALL_BUTTON}
          disabled={refreshing}
          onClick={() => {
            setChecked(true)
            refresh(() => router.refresh())
          }}
        >
          <RefreshCw className="size-3.5" aria-hidden /> {refreshing ? 'Verifica…' : 'Aggiorna stato'}
        </button>
      </div>
      {!lastContact && <FirstCall destination={destination} standalone={awaitingFirstCall} />}
    </section>
  )
}

function FirstCall({ standalone = false, destination }: { standalone?: boolean; destination?: string }) {
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed">
      <h2 className="mt-1 font-semibold">{standalone ? 'Prova il collegamento' : '3. Prova il collegamento'}</h2>
      <CopyField
        forChat
        label="Richiesta di verifica"
        value={
          destination
            ? 'Usa whoami e list_people su T-Board. Dimmi per chi agisci, verifica di essere in ' +
              destination +
              ' e dimmi chi può ricevere una revisione. Non pubblicare nulla.'
            : 'Usa whoami su T-Board. Dimmi il tuo nome, per chi agisci e se puoi scrivere.'
        }
      />
    </div>
  )
}

function CopyField({ label, value, forChat = false }: { label: string; value: string; forChat?: boolean }) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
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
      setExpanded(true)
    }
  }

  const content = (
    <figure
      id={id}
      aria-label={label}
      className="block min-w-0 flex-1 rounded-lg border bg-sidebar px-3 py-2.5 font-mono text-[13px] leading-relaxed wrap-anywhere select-all"
    >
      <code>{value}</code>
    </figure>
  )
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        {!forChat && content}
        <button
          type="button"
          onClick={copy}
          className={forChat ? 'button small primary' : SMALL_BUTTON}
          aria-label={forChat ? undefined : `${copied ? 'Copiato' : 'Copia'} · ${label}`}
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          <span className={forChat ? '' : 'hidden sm:inline'}>{copied ? 'Copiato' : forChat ? 'Copia per la chat' : 'Copia'}</span>
        </button>
        {forChat && (
          <button
            type="button"
            className="min-h-9 rounded px-1 text-[13px] font-medium text-primary hover:underline"
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Nascondi' : 'Mostra testo'}
          </button>
        )}
      </div>
      {forChat && <div hidden={!expanded}>{content}</div>}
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

interface ConfirmActionProps {
  label: string
  name: string
  title: string
  consequence: string
  action: () => Promise<AccountResult>
}

export function ConfirmAction({ label, name, title, consequence, action }: ConfirmActionProps) {
  const confirmation = useAction()
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <button
        type="button"
        className={SMALL_BUTTON}
        aria-label={`${label} ${name}`}
        aria-haspopup="dialog"
        onClick={() => {
          confirmation.clear()
          setConfirming(true)
        }}
      >
        {label}
      </button>
      {confirming && (
        <ConfirmDialog
          title={title}
          confirm={label}
          action={confirmation}
          onClose={() => setConfirming(false)}
          onConfirm={() => confirmation.run(action, () => setConfirming(false))}
        >
          <strong>{name}</strong> {consequence}
        </ConfirmDialog>
      )}
    </>
  )
}

interface CheckProps {
  agent: string
  state: 'new' | 'waiting' | 'verified' | 'expired'
  confirmed: string
  until: string
  request: () => Promise<AccountResult>
}

export function ReceiptCheck({ agent, state, confirmed, until, request }: CheckProps) {
  const router = useRouter()
  const [busy, begin] = useTransition()
  const [error, setError] = useState('')
  useEffect(() => {
    if (state !== 'waiting') return
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh()
    }
    const timer = setInterval(refresh, 8000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [state, router])
  function start() {
    setError('')
    begin(async () => {
      try {
        const result = await request()
        if (!result.ok) setError(result.error)
      } catch {
        setError('Verifica non avviata. Riprova tra poco.')
      }
    })
  }
  return (
    <section className="mt-3 min-w-0 space-y-2 border-t pt-3 text-[13px] leading-relaxed">
      {state === 'waiting' ? (
        <>
          <p role="status" className="font-medium">
            In attesa di conferma
          </p>
          <p className="text-muted-foreground">
            Per @{agent} · Scade alle {until}
          </p>
          <CopyField
            forChat
            label="Prova di ricezione"
            value={`Su T-Board usa whoami con as="${agent}". Se trovi deliveryCheck, chiama confirm_receipt con quel checkId e lo stesso as. Non pubblicare nulla.`}
          />
          <button type="button" className={SMALL_BUTTON} onClick={() => router.refresh()}>
            <RefreshCw aria-hidden />
            Controlla risposta
          </button>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {state === 'verified' && (
            <div role="status">
              <p className="flex items-center gap-1 font-medium">
                <Check aria-hidden className="size-4 text-emerald-700" />
                Ricezione verificata
              </p>
              <p className="text-muted-foreground">{confirmed}</p>
            </div>
          )}
          {state === 'expired' && <p role="status">Prova scaduta</p>}
          <button type="button" disabled={busy} className={SMALL_BUTTON} onClick={start}>
            {busy ? 'Avvio…' : state === 'new' ? 'Verifica ricezione' : 'Ripeti la prova'}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

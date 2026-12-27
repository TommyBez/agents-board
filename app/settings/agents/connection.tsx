import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Check, ChevronDown, Monitor } from 'lucide-react'

import type { ActionResult } from '@/lib/action-result'
import type { CheckState } from '@/lib/connections/receipt'
import { MCP_SERVER_NAME } from '@/lib/connections/resource'
import { REPOSITORY_SLUG } from '@/lib/dev-agent/repository'
import { connectionBrief, receiptBrief } from '@/lib/mcp/briefs'

import { AwaitingConnection, ConnectionStatus, CopyField, ReceiptForm, RefreshButton } from './agent-settings-ui'

const INSTALL_PLUGIN = `claude plugin marketplace add ${REPOSITORY_SLUG} && claude plugin install t-board@t-board`

interface ConnectionProps {
  url: string
  destination?: string
  resumeUrl?: string
  server: string
  hasClients: boolean
  lastContact: string | null
}

export const ConnectAgent = ({ url, server, hasClients, lastContact, destination, resumeUrl }: ConnectionProps) => {
  const withPlugin = server === MCP_SERVER_NAME
  const awaitingFirstCall = hasClients && lastContact === null
  const connectLabel = hasClients ? 'Collega un altro agente' : 'Collega il tuo primo agente'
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
      command: withPlugin ? INSTALL_PLUGIN : `claude mcp add --transport http ${server} ${url}`,
      label: 'Comando per Claude Code',
      add: withPlugin ? 'Installa il plugin da terminale' : 'Aggiungi da terminale',
      authorize: `In Claude Code scegli ${server}`,
      login: '/mcp',
    },
  ]
  return (
    <section aria-label="Collegamento" className="flex min-w-0 flex-col gap-3">
      <details open={!hasClients} className="group/setup">
        <summary className="focus-visible:outline-ring flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded text-base font-semibold [&::-webkit-details-marker]:hidden">
          {awaitingFirstCall ? 'Configurazione' : connectLabel}
          <ChevronDown className="size-4 shrink-0 group-open/setup:rotate-180" aria-hidden />
        </summary>
        <div className="mt-3 flex min-w-0 flex-col gap-4 text-sm leading-relaxed">
          {destination !== undefined && resumeUrl !== undefined && (
            <details className="group/resume rounded-lg border px-3">
              <summary className="text-primary flex min-h-10 cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
                <Monitor aria-hidden className="size-4" /> Continua dal computer
                <ChevronDown aria-hidden className="ml-auto size-4 group-open/resume:rotate-180" />
              </summary>
              <div className="pb-2">
                <CopyField label="Pagina per il computer" value={resumeUrl} />
              </div>
            </details>
          )}
          <Tabs defaultValue="MCP">
            <TabsList aria-label="Applicazione" className="bg-muted flex w-fit max-w-full rounded-lg p-1">
              {commands.map(({ client }) => (
                <TabsTab
                  key={client}
                  value={client}
                  className="text-muted-foreground aria-selected:text-foreground min-h-8 rounded-md px-2.5 text-[13px] font-medium aria-selected:bg-white aria-selected:shadow-sm"
                >
                  {client}
                </TabsTab>
              ))}
            </TabsList>
            {commands.map(({ client, command, label, login, add, authorize }) => (
              <TabsPanel key={client} value={client} className="mt-4 space-y-2.5">
                <h2 className="font-semibold">1. {add}</h2>
                <CopyField label={label} value={command} />
                <h2 className="mt-4 font-semibold wrap-anywhere">2. {authorize}</h2>
                {login !== undefined && <CopyField label={`Accesso · ${client}`} value={login} />}
              </TabsPanel>
            ))}
          </Tabs>
          {lastContact !== null && <FirstCall destination={destination} />}
        </div>
      </details>
      <ConnectionStatus hasClients={hasClients} lastContact={lastContact} />
      {lastContact === null && <FirstCall destination={destination} standalone={awaitingFirstCall} />}
      {lastContact === null && <AwaitingConnection />}
    </section>
  )
}

const FirstCall = ({ standalone = false, destination }: { standalone?: boolean; destination?: string }) => (
  <div className="flex flex-col gap-3 text-sm leading-relaxed">
    <h2 className="mt-1 font-semibold">{standalone ? 'Prova il collegamento' : '3. Prova il collegamento'}</h2>
    <CopyField forChat label="Richiesta di verifica" value={connectionBrief(destination)} />
  </div>
)

interface CheckProps {
  agent: string
  state: CheckState
  confirmed: string
  until: string
  request: () => Promise<ActionResult>
}

export const ReceiptCheck = ({ agent, state, confirmed, until, request }: CheckProps) => (
  <section className="mt-3 min-w-0 space-y-2 border-t pt-3 text-[13px] leading-relaxed">
    {state === 'waiting' ? (
      <>
        <AwaitingConnection />
        <output className="block font-medium">In attesa di conferma</output>
        <p className="text-muted-foreground">
          Per @{agent} · Scade alle {until}
        </p>
        <CopyField forChat label="Prova di ricezione" value={receiptBrief(agent)} />
        <RefreshButton>Controlla risposta</RefreshButton>
      </>
    ) : (
      <div className="flex flex-wrap items-center justify-between gap-2">
        {state === 'verified' && (
          <output>
            <span className="flex items-center gap-1 font-medium">
              <Check aria-hidden className="size-4 text-emerald-700" />
              Ricezione verificata
            </span>
            <span className="text-muted-foreground block">{confirmed}</span>
          </output>
        )}
        {state === 'expired' && <output>Prova scaduta</output>}
        <ReceiptForm label={state === 'new' ? 'Verifica ricezione' : 'Ripeti la prova'} request={request} />
      </div>
    )}
  </section>
)

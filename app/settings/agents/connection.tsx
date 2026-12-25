import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { Check, ChevronDown, Monitor } from 'lucide-react'

import { APP_URL } from '@/lib/app-url'
import type { listAuthorizedClients } from '@/lib/connections/clients'
import { checkState } from '@/lib/connections/receipt'
import { MCP_RESOURCE_URL, MCP_SERVER_NAME } from '@/lib/connections/resource'
import { formatDate } from '@/lib/dates'
import { REPOSITORY_SLUG } from '@/lib/dev-agent/repository'
import { connectionBrief, receiptBrief } from '@/lib/mcp/briefs'
import { spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { agentSettingsPath } from '@/lib/spaces/routes'

import { checkReceipt } from './actions'
import { AwaitingConnection, ConnectionStatus, CopyField, ReceiptForm, RefreshButton } from './agent-settings-ui'

const INSTALL_PLUGIN = `claude plugin marketplace add ${REPOSITORY_SLUG} && claude plugin install t-board@t-board`

interface ConnectionProps {
  space?: Space
  hasClients: boolean
  lastContact: string | null
}

export const ConnectAgent = ({ space, hasClients, lastContact }: ConnectionProps) => {
  const server = space ? `${MCP_SERVER_NAME}-${space.path.slice(-8)}` : MCP_SERVER_NAME
  const awaitingFirstCall = hasClients && lastContact === null
  const connectLabel = hasClients ? 'Collega un altro agente' : 'Collega il tuo primo agente'
  const commands = [
    {
      client: 'MCP',
      command: MCP_RESOURCE_URL,
      label: 'Indirizzo MCP',
      add: 'Server remoto · HTTP',
      authorize: 'Connetti dall’app',
    },
    {
      client: 'Codex',
      command: `codex mcp add ${server} --url ${MCP_RESOURCE_URL}`,
      label: 'Comando per Codex',
      add: 'Aggiungi da terminale',
      authorize: 'Accedi da terminale',
      login: `codex mcp login ${server}`,
    },
    {
      client: 'Claude Code',
      command: space ? `claude mcp add --transport http ${server} ${MCP_RESOURCE_URL}` : INSTALL_PLUGIN,
      label: 'Comando per Claude Code',
      add: space ? 'Aggiungi da terminale' : 'Installa il plugin da terminale',
      authorize: `In Claude Code scegli ${server}`,
      login: '/mcp',
    },
  ]
  const firstCall = (
    <div className="flex flex-col gap-3 text-sm leading-relaxed">
      <h2 className="mt-1 font-semibold">{awaitingFirstCall ? 'Prova il collegamento' : '3. Prova il collegamento'}</h2>
      <CopyField forChat label="Richiesta di verifica" value={connectionBrief(space && spaceTitle(space))} />
    </div>
  )
  return (
    <section aria-label="Collegamento" className="flex min-w-0 flex-col gap-3">
      <details open={!hasClients} className="group/setup">
        <summary className="focus-visible:outline-ring flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded text-base font-semibold [&::-webkit-details-marker]:hidden">
          {awaitingFirstCall ? 'Configurazione' : connectLabel}
          <ChevronDown className="size-4 shrink-0 group-open/setup:rotate-180" aria-hidden />
        </summary>
        <div className="mt-3 flex min-w-0 flex-col gap-4 text-sm leading-relaxed">
          {space && (
            <details className="group/resume rounded-lg border px-3">
              <summary className="text-primary flex min-h-10 cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
                <Monitor aria-hidden className="size-4" /> Continua dal computer
                <ChevronDown aria-hidden className="ml-auto size-4 group-open/resume:rotate-180" />
              </summary>
              <div className="pb-2">
                <CopyField label="Pagina per il computer" value={APP_URL + agentSettingsPath(space.path)} />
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
          {lastContact !== null && firstCall}
        </div>
      </details>
      <ConnectionStatus hasClients={hasClients} lastContact={lastContact} />
      {lastContact === null && firstCall}
      {lastContact === null && <AwaitingConnection />}
    </section>
  )
}

interface ReceiptCheckProps {
  agent: string
  client: Awaited<ReturnType<typeof listAuthorizedClients>>[number]
}

export const ReceiptCheck = ({ agent, client }: ReceiptCheckProps) => {
  const { state, until } = checkState(client)
  return (
    <section className="mt-3 min-w-0 space-y-2 border-t pt-3 text-[13px] leading-relaxed">
      {state === 'waiting' ? (
        <>
          <AwaitingConnection />
          <output className="block font-medium">In attesa di conferma</output>
          <p className="text-muted-foreground">
            Per @{agent} · Scade alle {formatDate(until, 'time')}
          </p>
          <CopyField forChat label="Prova di ricezione" value={receiptBrief(agent)} />
          <RefreshButton label="Controlla risposta" />
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {state === 'verified' && (
            <output>
              <span className="flex items-center gap-1 font-medium">
                <Check aria-hidden className="size-4 text-emerald-700" />
                Ricezione verificata
              </span>
              <span className="text-muted-foreground block">{formatDate(client.confirmedAt)}</span>
            </output>
          )}
          {state === 'expired' && <output>Prova scaduta</output>}
          <ReceiptForm
            label={state === 'new' ? 'Verifica ricezione' : 'Ripeti la prova'}
            request={checkReceipt.bind(null, client.clientId)}
          />
        </div>
      )}
    </section>
  )
}

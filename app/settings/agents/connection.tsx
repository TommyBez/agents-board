import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { ChevronDown } from 'lucide-react'

import { MCP_SERVER_NAME } from '@/lib/connections/resource'
import { REPOSITORY_SLUG } from '@/lib/dev-agent/repository'

import { RefreshOnFocus, CopyField } from './agent-settings-ui'

const INSTALL_PLUGIN = `claude plugin marketplace add ${REPOSITORY_SLUG} && claude plugin install t-board@t-board`

interface ConnectionProps {
  url: string
  server: string
  hasClients: boolean
  expanded: boolean
}

export const ConnectAgent = ({ url, server, hasClients, expanded }: ConnectionProps) => {
  const withPlugin = server === MCP_SERVER_NAME
  const connectLabel = hasClients ? 'Collega un altro agente' : 'Collega il tuo primo agente'
  const commands = [
    {
      client: 'MCP',
      command: url,
      label: 'Indirizzo MCP',
      add: 'Server remoto · HTTP',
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
      <details open={expanded || !hasClients} className="group/setup">
        <summary className="focus-visible:outline-ring flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded text-base font-semibold [&::-webkit-details-marker]:hidden">
          {connectLabel}
          <ChevronDown className="size-4 shrink-0 group-open/setup:rotate-180" aria-hidden />
        </summary>
        <div className="mt-3 flex min-w-0 flex-col gap-4 text-sm leading-relaxed">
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
                <h2 className="font-semibold">{add}</h2>
                <CopyField label={label} value={command} />
                {login !== undefined && (
                  <>
                    <h2 className="mt-4 font-semibold wrap-anywhere">{authorize}</h2>
                    <CopyField label={`Accesso · ${client}`} value={login} />
                  </>
                )}
              </TabsPanel>
            ))}
          </Tabs>
        </div>
      </details>
      <RefreshOnFocus />
    </section>
  )
}

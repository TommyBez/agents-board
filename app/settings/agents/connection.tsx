'use client'

import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useId, useState } from 'react'

import { cn } from '@/lib/utils'

import { CopyField, RefreshOnFocus } from './agent-settings-ui'

interface ConnectionProps {
  url: string
  server: string
  pluginCommand: string
  hasClients: boolean
  expanded: boolean
  targetSpaceName?: string
  blockedSpaces: string[]
}

interface ClientSetup {
  client: string
  command: string
  label: string
  add: string
  authorize?: string
  login?: string
  note?: string
  manual?: boolean
}

const BlockedSpacesNotice = ({ spaces }: { spaces: string[] }) => {
  if (spaces.length === 0) {
    return null
  }
  if (spaces.length <= 2) {
    return <p className="text-muted-foreground text-xs leading-relaxed">Connections disabled by the manager in {spaces.join(' and ')}.</p>
  }
  return (
    <details className="group/blocked text-muted-foreground text-xs">
      <summary className="hover:text-foreground inline-flex min-h-6 cursor-pointer list-none items-center gap-1 rounded-sm [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 shrink-0 transition-transform group-open/blocked:rotate-90" aria-hidden />
        Connections disabled by the manager in {spaces.length} spaces
      </summary>
      <p className="mt-1 pl-4 leading-relaxed wrap-anywhere">{spaces.join(', ')}</p>
    </details>
  )
}

export const ConnectAgent = ({ url, server, pluginCommand, hasClients, expanded, targetSpaceName, blockedSpaces }: ConnectionProps) => {
  const [open, setOpen] = useState(!hasClients || expanded)
  const panelId = useId()

  const commands: ClientSetup[] = [
    {
      client: 'Claude Code',
      command: pluginCommand,
      label: 'Claude Code command',
      add: '1. Install the plugin from the terminal',
      authorize: `2. In Claude Code, choose ${server}`,
      login: '/mcp',
    },
    {
      client: 'Codex',
      command: `codex mcp add ${server} --url ${url}`,
      label: 'Codex command',
      add: '1. Add the server from the terminal',
      authorize: '2. Sign in from the terminal',
      login: `codex mcp login ${server}`,
    },
    {
      client: 'Manual MCP',
      command: url,
      label: 'MCP address',
      add: 'Remote MCP server (HTTP)',
      note: 'Add this address to the MCP client: the first time you connect, the browser opens so you can choose the spaces and permissions.',
      manual: true,
    },
  ]

  const body = (
    <div id={panelId} className="flex min-w-0 flex-col gap-4 text-sm leading-relaxed">
      <div className="space-y-1.5">
        <p className="text-muted-foreground text-[13px] leading-relaxed">
          Connect T-Board once: you will choose the spaces and permissions (read only or read and write) during authorization in the browser
          and you can change them here at any time.
          {targetSpaceName !== undefined && (
            <>
              {' '}
              When the browser opens, enable <strong className="text-foreground font-medium">{targetSpaceName}</strong>.
            </>
          )}
        </p>
        <BlockedSpacesNotice spaces={blockedSpaces} />
      </div>

      <Tabs defaultValue="Claude Code">
        <TabsList aria-label="Application" className="bg-muted flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg p-1">
          {commands.map(({ client, manual }) => (
            <TabsTab
              key={client}
              value={client}
              className={cn(
                'aria-selected:text-foreground min-h-8 rounded-md px-2.5 text-[13px] font-medium aria-selected:bg-white aria-selected:shadow-sm',
                manual === true ? 'text-muted-foreground/80' : 'text-muted-foreground'
              )}
            >
              {client}
            </TabsTab>
          ))}
        </TabsList>

        {commands.map(({ client, command, label, login, add, authorize, note }) => (
          <TabsPanel key={client} value={client} className="mt-4 space-y-2.5">
            <p className="font-semibold">{add}</p>
            <CopyField label={label} value={command} />
            {note !== undefined && <p className="text-muted-foreground text-xs leading-relaxed">{note}</p>}
            {login !== undefined && (
              <>
                <p className="mt-4 font-semibold wrap-anywhere">{authorize}</p>
                <CopyField label={`Sign in · ${client}`} value={login} />
              </>
            )}
          </TabsPanel>
        ))}
      </Tabs>
    </div>
  )

  return (
    <section aria-label="Connection" className="flex min-w-0 flex-col">
      {hasClients ? (
        <div className="bg-muted/25 rounded-xl border">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => {
              setOpen((value) => !value)
            }}
            className="flex min-h-12 w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold"
          >
            <span className="inline-flex items-center gap-2">
              <Plus className="text-primary size-4 shrink-0" aria-hidden />
              Connect another agent
            </span>
            <ChevronDown className={cn('text-muted-foreground size-4 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
          </button>
          {open && <div className="border-t px-4 py-4">{body}</div>}
        </div>
      ) : (
        <div className="bg-muted/25 flex min-w-0 flex-col gap-3 rounded-xl border p-4">
          <h2 className="text-base font-semibold">Connect your first agent</h2>
          {body}
        </div>
      )}
      <RefreshOnFocus />
    </section>
  )
}

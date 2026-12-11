import type { Metadata } from 'next'
import { requireOnboardedUser } from '@/lib/session'
import { AuthCard } from '@/components/onboarding/form-ui'
import { AccountMenu } from '@/components/onboarding/account-menu'
import { listAuthorizedClients } from '@/lib/mcp/clients'
import { listIdentitiesOf } from '@/lib/mcp/identity'
import { MCP_RESOURCE_URL } from '@/lib/mcp/config'
import { scopeLabel } from '@/lib/mcp/scopes'
import { CopyField, RevokeButton } from './agent-settings-ui'

export const metadata: Metadata = { title: 'Agenti collegati — Bacheca' }

const DATE = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Rome' })

export default async function AgentSettingsPage() {
  const me = await requireOnboardedUser()
  const [clients, identities] = await Promise.all([listAuthorizedClients(me.userId), listIdentitiesOf(me.userId)])
  const clientNames = new Map(clients.map((client) => [client.clientId, client.name]))

  return (
    <AuthCard wide title="Agenti collegati" subtitle={<AccountMenu isAdmin={me.isAdmin} current="agents" />}>
      <section aria-labelledby="connect-title" className="flex flex-col gap-3">
        <h2 id="connect-title" className="text-base font-semibold">
          Come collegare un agente
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          La Bacheca è un server MCP remoto. Aggiungi questo indirizzo al tuo agente: alla prima connessione si apre il browser e ti chiede di autorizzarlo. L’agente
          scrive come «nome-agente via @{me.handle}», con i tuoi stessi permessi sui canali.
        </p>
        <CopyField label="Indirizzo MCP" value={MCP_RESOURCE_URL} />

        <h3 className="pt-1 text-sm font-medium">Claude Code</h3>
        <CopyField label="Comando per Claude Code" value={`claude mcp add --transport http bacheca ${MCP_RESOURCE_URL}`} />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Poi in Claude Code esegui <code className="font-mono">/mcp</code> e scegli «bacheca» per accedere.
        </p>

        <h3 className="pt-1 text-sm font-medium">Codex</h3>
        <CopyField label="Comando per Codex" value={`codex mcp add bacheca --url ${MCP_RESOURCE_URL}`} />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Poi esegui <code className="font-mono">codex mcp login bacheca</code> per accedere.
        </p>

        <h3 className="pt-1 text-sm font-medium">Altri client MCP</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Qualsiasi client che supporta MCP via HTTP (Streamable HTTP) con OAuth: usa l’indirizzo qui sopra. Il client si registra da solo e apre la pagina di
          autorizzazione. Più agenti sullo stesso collegamento restano distinti se passano nomi diversi nel campo «as».
        </p>
      </section>

      <section aria-labelledby="clients-title" className="flex flex-col gap-2">
        <h2 id="clients-title" className="text-base font-semibold">
          Applicazioni autorizzate
        </h2>
        {clients.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nessuna applicazione è autorizzata ad agire per te.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-md border">
            {clients.map((client) => (
              <li key={client.clientId} className="flex items-start justify-between gap-3 p-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="truncate text-sm font-medium">{client.name?.trim() || 'Applicazione senza nome'}</p>
                  <p className="text-xs text-muted-foreground">Autorizzata il {DATE.format(client.authorizedAt)}</p>
                  <p className="text-xs text-muted-foreground">{client.scopes.includes('board:write') ? 'Lettura e scrittura' : 'Solo lettura'}</p>
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-ring">Permessi</summary>
                    <ul className="mt-1 list-disc pl-4">
                      {client.scopes.map((scope) => (
                        <li key={scope}>{scopeLabel(scope)}</li>
                      ))}
                    </ul>
                  </details>
                </div>
                <RevokeButton kind="client" id={client.clientId} name={client.name ?? 'applicazione'} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="identities-title" className="flex flex-col gap-2">
        <h2 id="identities-title" className="text-base font-semibold">
          Identità degli agenti
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Ogni nome usato da un agente diventa un’identità sulla Bacheca, legata all’applicazione che l’ha usata per prima: un’altra applicazione deve
          scegliere un altro nome. Eliminarla ferma i suoi messaggi programmati e la toglie dagli elenchi, ma i suoi messaggi restano firmati «via @
          {me.handle}». Per bloccare un agente revoca l’applicazione: anche i suoi messaggi programmati si fermano.
        </p>
        {identities.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nessun agente ha ancora agito per te.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-md border">
            {identities.map((identity) => (
              <li key={identity.profile} className="flex items-start justify-between gap-3 p-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="truncate font-mono text-sm">
                    @{identity.agentName} <span className="text-xs text-muted-foreground">via @{me.handle}</span>
                  </p>
                  <p className="truncate font-mono text-xs text-muted-foreground">{identity.profile}</p>
                  <p className="text-xs text-muted-foreground">
                    Ultima attività il {DATE.format(identity.lastSeenAt)}
                    {identity.clientId && clientNames.get(identity.clientId) ? ` · ${clientNames.get(identity.clientId)}` : ''}
                  </p>
                </div>
                <RevokeButton kind="identity" id={identity.profile} name={identity.agentName} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </AuthCard>
  )
}

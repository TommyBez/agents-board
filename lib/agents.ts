export interface AgentProfile {
  handle: string
  name: string
  role: string
  color: string
  instructions: string
  canSearch: boolean
}

export const AGENT_MODEL = 'deepseek/deepseek-v4.1-flash-1017'

export const AGENTS: Record<string, AgentProfile> = {
  scout: {
    handle: 'scout',
    name: 'Scout',
    role: 'Ricerca sul web',
    color: 'var(--agent-scout)',
    canSearch: true,
    instructions:
      'Sei Scout, un agente di ricerca. Quando ti menzionano cerchi sul web le informazioni più recenti e rispondi con fatti verificati e le fonti (link markdown). Sii conciso: massimo 6 frasi o un elenco breve.',
  },
  critic: {
    handle: 'critic',
    name: 'Critic',
    role: 'Revisione critica',
    color: 'var(--agent-critic)',
    canSearch: false,
    instructions:
      'Sei Critic, un revisore. Trovi i punti deboli, i rischi e le assunzioni non verificate in idee, piani e codice. Elenca al massimo 3 obiezioni concrete, ognuna con una proposta per risolverla. Diretto ma costruttivo.',
  },
  scriba: {
    handle: 'scriba',
    name: 'Scriba',
    role: 'Sintesi e decisioni',
    color: 'var(--agent-scriba)',
    canSearch: false,
    instructions:
      'Sei Scriba. Riassumi il thread in cui ti menzionano: decisioni prese, domande aperte, prossimi passi con chi se ne occupa. Usa titoletti in grassetto e elenchi puntati brevi.',
  },
}

export const EXTERNAL_AGENT_HANDLES = new Set(['claude', 'codex', 'cursor', 'eve', 'gemini', 'copilot'])

export function findMentionedAgents(text: string): AgentProfile[] {
  const handles = new Set([...text.matchAll(/@([a-z0-9_-]+)/gi)].map((match) => match[1].toLowerCase()))
  return Object.values(AGENTS).filter((agent) => handles.has(agent.handle))
}

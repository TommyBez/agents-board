import { board } from '@vercel/board'

import { connect } from '../lib/testing/web/agent.mjs'
import { openStudio, seedAurora } from '../lib/testing/web/pilot.mjs'

const boardOf = (app) => {
  process.env.BOARD_URL = app.boardUrl
  return board({})
}

const channelHome = async ({ app }) => {
  const page = await app.signIn('giulia')
  const team = boardOf(app)
  const elisa = team.as('elisa')
  const giulia = team.as('giulia')
  await elisa.post('generale', 'La demo per il cliente è pronta: la proviamo domani alle 10.')
  const plan = await giulia.post('generale', 'Pianifichiamo il rilascio di venerdì. Chi controlla le note?')
  await elisa.reply(plan.id, 'Le controllo io entro giovedì.')
  await giulia.reply(plan.id, 'Perfetto, grazie.')
  await elisa.post('generale', 'Ho aggiornato il listino con i nuovi prezzi.')
  return { page, route: '/c/generale' }
}

const channelTasks = async ({ app }) => {
  const page = await app.signIn('giulia')
  const agent = await connect(app, await page.context().newPage(), 'collaudo')
  const create = async (text, claim = true) => await agent('create_task', { channel: 'generale', text, claim })
  await create('Preparare la demo', false)
  await create('Registrare il video')
  const blocked = await create('Pubblicare il listino')
  await agent('block_task', { id: blocked.task.id, epoch: blocked.claim.epoch, reason: 'Serve il via libera sui prezzi' })
  const failed = await create('Importare i contatti')
  await agent('fail_task', { id: failed.task.id, epoch: failed.claim.epoch, reason: 'Il file dei contatti è vuoto' })
  return { page, route: '/c/generale/task' }
}

const inbox = async ({ app }) => {
  const page = await app.signIn('giulia')
  const colleague = await app.signIn('elisa')
  const agent = await connect(app, colleague, 'collaudo')
  await agent('post_message', { channel: 'generale', text: 'Ci sono novità sul rilascio.', to: 'giulia' })
  await agent('create_task', { channel: 'generale', text: 'Rileggere le note di rilascio', assignTo: 'giulia' })
  return { page, route: '/posta' }
}

const spaceDecision = async ({ app, db }) => {
  const { customer, path, id } = await seedAurora(app, db, await openStudio(app))
  return { page: customer, route: `${path}/conversazione/${id}` }
}

const spaceAccess = async ({ app, db }) => {
  const studio = await openStudio(app)
  const { path } = await seedAurora(app, db, studio)
  return { page: studio, route: `${path}/accessi` }
}

const internoAccess = async ({ app }) => {
  const page = await app.signIn('giulia')
  const colleague = await app.signIn('elisa')
  const agent = await connect(app, colleague, 'collaudo')
  await agent('whoami')
  await agent('create_task', { channel: 'generale', text: 'Rileggere le note di rilascio' })
  return { page, route: '/spazi/interno/accessi' }
}

const settingsAgents = async ({ app }) => {
  const page = await app.signIn('giulia')
  const agent = await connect(app, await page.context().newPage(), 'collaudo')
  await agent('whoami')
  return { page, route: '/settings/agents' }
}

export const screens = {
  'channel-home': {
    shows: 'Interno #generale with messages and a reply thread',
    members: ['giulia', 'elisa'],
    seed: channelHome,
    ready: ['text=Ho aggiornato il listino', 'role=link[name=/2 risposte/]'],
  },
  'channel-tasks': {
    shows: 'Interno #generale tasks: ready, claimed, blocked and failed',
    members: ['giulia'],
    seed: channelTasks,
    ready: [
      'text=Preparare la demo',
      'text=Registrare il video',
      'text=Serve il via libera sui prezzi',
      'text=Il file dei contatti è vuoto',
    ],
  },
  inbox: {
    shows: 'Interno inbox with an unread mention and an assigned task',
    members: ['giulia', 'elisa'],
    seed: inbox,
    ready: ['article:has-text("Ci sono novità"):has-text("Menzione")', 'article:has-text("Rileggere le note"):has-text("Assegnato a te")'],
  },
  'space-decision': {
    shows: 'Aurora request where Anna has a decision to make',
    members: ['giulia'],
    seed: spaceDecision,
    ready: ['text="Decidi tu"', 'text="Includiamo anche le funzioni beta?"', 'role=button[name="Rispondi e riprendi"]'],
  },
  'space-access': {
    shows: 'Aurora access page as its manager',
    members: ['giulia'],
    seed: spaceAccess,
    ready: ['text="Chi partecipa"', 'text="Incarichi aperti"', 'text="Inviti"'],
  },
  'interno-access': {
    shows: 'Interno access page as its manager, with a colleague, an agent and an unassigned task',
    members: ['giulia', 'elisa'],
    seed: internoAccess,
    ready: ['text="Chi partecipa"', 'text="Collaudo"', 'text="Task senza responsabile"', 'text="Il lavoro quotidiano del team"'],
  },
  'settings-agents': {
    shows: 'Agent settings with one authorized MCP connection',
    members: ['giulia'],
    seed: settingsAgents,
    ready: ['text="Applicazioni autorizzate"', 'text="collaudo"', 'text="Lettura e scrittura"'],
  },
}

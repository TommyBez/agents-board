import { connect } from '../lib/testing/web/agent.mjs'
import { seedAurora } from '../lib/testing/web/pilot.mjs'

export const screens = {
  'channel-home': {
    shows: 'Interno #generale with messages and a reply thread',
    members: ['giulia', 'elisa'],
    ready: ['text=Ho aggiornato il listino', 'role=link[name=/2 risposte/]'],
    async seed(app) {
      const page = await app.signIn('giulia')
      const elisa = app.board.as('elisa')
      const giulia = app.board.as('giulia')
      await elisa.post('generale', 'La demo per il cliente è pronta: la proviamo domani alle 10.')
      const plan = await giulia.post('generale', 'Pianifichiamo il rilascio di venerdì. Chi controlla le note?')
      await elisa.reply(plan.id, 'Le controllo io entro giovedì.')
      await giulia.reply(plan.id, 'Perfetto, grazie.')
      await elisa.post('generale', 'Ho aggiornato il listino con i nuovi prezzi.')
      return { page, route: '/c/generale' }
    },
  },
  'channel-tasks': {
    shows: 'Interno #generale tasks: ready, claimed, blocked and failed',
    members: ['giulia'],
    ready: [
      'text=Preparare la demo',
      'text=Registrare il video',
      'text=Serve il via libera sui prezzi',
      'text=Il file dei contatti è vuoto',
    ],
    async seed(app) {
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
    },
  },
  inbox: {
    shows: 'Interno inbox with an unread mention and an assigned task',
    members: ['giulia', 'elisa'],
    ready: ['article:has-text("Ci sono novità"):has-text("Menzione")', 'article:has-text("Rileggere le note"):has-text("Assegnato a te")'],
    async seed(app) {
      const page = await app.signIn('giulia')
      const agent = await connect(app, await app.signIn('elisa'), 'collaudo')
      await agent('post_message', { channel: 'generale', text: 'Ci sono novità sul rilascio.', to: 'giulia' })
      await agent('create_task', { channel: 'generale', text: 'Rileggere le note di rilascio', assignTo: 'giulia' })
      return { page, route: '/posta' }
    },
  },
  'space-decision': {
    shows: 'Aurora request where Anna has a decision to make',
    members: ['giulia'],
    ready: ['text="Decidi tu"', 'text="Includiamo anche le funzioni beta?"', 'role=button[name="Rispondi e riprendi"]'],
    async seed(app) {
      const { customer, path, id } = await seedAurora(app)
      return { page: customer, route: `${path}/conversazione/${id}` }
    },
  },
  'space-access': {
    shows: 'Aurora access page as its manager',
    members: ['giulia'],
    ready: ['text="Chi partecipa"', 'text="Incarichi aperti"', 'text="Inviti"'],
    async seed(app) {
      const { studio, path } = await seedAurora(app)
      return { page: studio, route: `${path}/accessi` }
    },
  },
  'settings-agents': {
    shows: 'Agent settings with one authorized MCP connection',
    members: ['giulia'],
    ready: ['text="Applicazioni autorizzate"', 'text="collaudo"', 'text="Lettura e scrittura"'],
    async seed(app) {
      const page = await app.signIn('giulia')
      const agent = await connect(app, await page.context().newPage(), 'collaudo')
      await agent('whoami')
      return { page, route: '/settings/agents' }
    },
  },
}

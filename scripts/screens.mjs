import { board } from '@vercel/board'

import { expireInvitation } from '../lib/testing/time.mjs'
import { connect } from '../lib/testing/web/agent.mjs'
import { openStudio, seedAurora } from '../lib/testing/web/pilot.mjs'
import { button, draft, inviteToInterno, send } from '../lib/testing/web/space-fixtures.mjs'
import { createMember } from '../lib/testing/workspace.mjs'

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
  await inviteToInterno(app, page, 'luca@example.test')
  return { page, route: '/spazi/interno/accessi' }
}

const adminRequest = async ({ app }) => {
  const visitor = await app.openPage()
  await visitor.goto('/request-invite')
  await visitor.getByLabel('Email', { exact: true }).fill('anna@example.test')
  await visitor.getByLabel('Nome e cognome').fill('Anna Rossi')
  await visitor.getByLabel(/^Con chi lavori e su che cosa/u).fill('Con Giulia, sui testi della campagna Aurora. Devo approvare le bozze.')
  await button(visitor, 'Richiedi un invito').click()
  await visitor.getByText('Richiesta ricevuta.').waitFor()
  await app.mailbox.receive('giulia@example.test')
  const studio = await openStudio(app)
  await draft(studio, 'Aurora', 'anna')
  return { page: studio, route: '/admin' }
}

const reviewRequest = async (page) => {
  const request = page.getByRole('listitem').filter({ hasText: 'Anna Rossi' })
  await button(request, 'Approva').click()
  await request.getByRole('combobox', { name: 'Spazio' }).selectOption({ label: 'Aurora' })
  await request.getByRole('radio', { name: 'Cliente' }).check()
}

const auroraInvitation = async (app) => {
  const studio = await openStudio(app)
  await draft(studio, 'Aurora', 'anna')
  return await send(app, studio, 'Aurora', 'anna@example.test', 'Giulia Bianchi')
}

const relative = (url) => url.slice(new URL(url).origin.length)

const invitation = async ({ app }) => ({ route: relative(await auroraInvitation(app)), page: await app.openPage() })

const invitationEnded = async ({ app, db }) => {
  const route = relative(await auroraInvitation(app))
  await expireInvitation(db, 'anna@example.test')
  return { route, page: await app.openPage() }
}

const invitationOtherAccount = async ({ app }) => ({ route: relative(await auroraInvitation(app)), page: await app.signIn('elisa') })

const invitationConfirm = async ({ app }) => {
  const route = relative(await auroraInvitation(app))
  const page = await app.openPage()
  await page.goto(route)
  await app.enterCode(page, 'anna')
  await button(page, 'Accetta e continua').waitFor()
  return { route, page }
}

const invitationProfile = async (seeds) => {
  const { page } = await invitationConfirm(seeds)
  await button(page, 'Accetta e continua').click()
  await page.waitForURL('**/onboarding?spazio=*')
  return { route: relative(page.url()), page }
}

const invitationsWaiting = async ({ app, db }) => {
  await createMember(db, 'anna', { internal: false })
  const studio = await openStudio(app)
  await draft(studio, 'Aurora', 'anna')
  await send(app, studio, 'Aurora', 'anna@example.test', 'Giulia Bianchi')
  await inviteToInterno(app, studio, 'anna@example.test', 'Giulia Bianchi')
  const page = await app.openPage()
  await page.goto('/sign-in')
  await app.enterCode(page, 'anna')
  await page.waitForURL('**/spazi')
  return { route: '/spazi', page }
}

const openSpaceMenu = async (page) => {
  await page.getByRole('button', { name: /^Cambia spazio/u }).click()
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
    shows: 'Interno access page as its manager, with a colleague, an agent, an invitation and an unassigned task',
    members: ['giulia', 'elisa'],
    seed: internoAccess,
    ready: [
      'text="Chi partecipa"',
      'text="Collaudo"',
      'text="Task senza responsabile"',
      'text="Il lavoro quotidiano del team"',
      'text="Inviato · Team"',
    ],
  },
  'admin-request': {
    shows: 'Administration, approving the request of Anna with the invitation form beside her answer',
    members: ['giulia'],
    seed: adminRequest,
    act: reviewRequest,
    ready: ['text=Con Giulia, sui testi della campagna Aurora', 'role=button[name="Controlla invito"] >> nth=0'],
  },
  'admin-summary': {
    shows: 'Administration, the summary of the invitation for Anna before it is sent',
    members: ['giulia'],
    seed: adminRequest,
    act: async (page) => {
      await reviewRequest(page)
      await button(page, 'Controlla invito').first().click()
    },
    ready: ['text="anna@example.test entra in Aurora come Cliente"', 'role=button[name="Invia invito in Aurora"]'],
  },
  invitation: {
    shows: 'The invitation to Aurora, as Anna opens it from the email',
    members: ['giulia'],
    seed: invitation,
    ready: ['text="Hai un invito in Aurora"', 'role=button[name="Invia il codice"]'],
  },
  'invitation-ended': {
    shows: 'An invitation that has expired',
    members: ['giulia'],
    seed: invitationEnded,
    ready: ['text="L’invito in Aurora non è più valido. Chiedi a Giulia di inviarne un altro."'],
  },
  'invitation-other-account': {
    shows: 'The invitation of Anna, opened by Elisa',
    members: ['giulia', 'elisa'],
    seed: invitationOtherAccount,
    ready: ['text="L’invito è per un altro indirizzo email"', 'role=button[name="Cambia account"]'],
  },
  'invitation-confirm': {
    shows: 'The confirmation Anna gives before she enters Aurora for the first time',
    members: ['giulia'],
    seed: invitationConfirm,
    ready: ['text="Entri in Aurora come Cliente"', 'role=button[name="Accetta e continua"]'],
  },
  'invitation-profile': {
    shows: 'The profile Anna completes on her first access',
    members: ['giulia'],
    seed: invitationProfile,
    ready: ['text="Profilo visibile in Aurora"', 'role=button[name="Entra in Aurora"]', 'role=button[name="Salva e collega un agente"]'],
  },
  'invitations-waiting': {
    shows: 'The spaces of Anna with two invitations to accept, and the notice in the space menu',
    members: ['giulia'],
    seed: invitationsWaiting,
    act: openSpaceMenu,
    ready: ['text="I tuoi inviti"', 'role=link[name="2 inviti da accettare"]'],
  },
  'settings-agents': {
    shows: 'Agent settings with one authorized MCP connection',
    members: ['giulia'],
    seed: settingsAgents,
    ready: ['text="Applicazioni autorizzate"', 'text="collaudo"', 'text="Lettura e scrittura"'],
  },
}

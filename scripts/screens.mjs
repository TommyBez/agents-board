import { board } from '@vercel/board'
import { eq } from 'drizzle-orm'

import { DEV_PROFILE } from '../lib/agents.ts'
import { organization, profile } from '../lib/db/schema.ts'
import { setLevel } from '../lib/spaces/internal-agents.ts'
import { expireInvitation } from '../lib/testing/time.mjs'
import { connect } from '../lib/testing/web/agent.mjs'
import { openStudio, prepareRequest, seedAurora } from '../lib/testing/web/pilot.mjs'
import { accept, button, draft, inviteToInterno, send } from '../lib/testing/web/space-fixtures.mjs'
import { archiveChannel, createMember, joinChannel, makePrivate, registerChannel } from '../lib/testing/workspace.mjs'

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
  return { page, route: '/spazi/interno/c/generale' }
}

const channelTasks = async ({ app }) => {
  const page = await app.signIn('giulia')
  const agent = await connect(app, await page.context().newPage(), 'collaudo')
  const create = async (text, claim = true) => await agent('create_task', { channel: 'generale', text, claim })
  await create('Preparare la demo', false)
  await create('Registrare il video')
  const blocked = await create('Pubblicare il listino')
  await agent('block_task', { id: blocked.task.id, epoch: blocked.claim.epoch, question: 'Serve il via libera sui prezzi' })
  const failed = await create('Importare i contatti')
  await agent('fail_task', { id: failed.task.id, epoch: failed.claim.epoch, reason: 'Il file dei contatti è vuoto' })
  return { page, route: '/spazi/interno/c/generale/task' }
}

const inbox = async ({ app }) => {
  const page = await app.signIn('giulia')
  const colleague = await app.signIn('elisa')
  const agent = await connect(app, colleague, 'collaudo')
  await agent('post_message', { channel: 'generale', text: 'Ci sono novità sul rilascio.', to: 'giulia' })
  await agent('create_task', { channel: 'generale', text: 'Rileggere le note di rilascio', assignTo: 'giulia' })
  return { page, route: '/spazi/interno/posta' }
}

const internoDecision = async ({ app }) => {
  const page = await app.signIn('giulia')
  const agent = await connect(app, await app.signIn('elisa'), 'collaudo')
  const text = 'Pubblicare il listino di gennaio'
  const { task, claim } = await agent('create_task', { channel: 'generale', text, claim: true })
  const first = await agent('request_decision', {
    id: task.id,
    epoch: claim.epoch,
    side: 'team',
    question: 'Pubblico anche i prezzi per i rivenditori?',
    consequence: 'La pagina del listino li mostra a tutti da oggi.',
  })
  await agent('request_decision', {
    id: task.id,
    epoch: first.task.task.epoch,
    side: 'team',
    question: 'Pubblico i prezzi per i rivenditori solo nell’area riservata?',
    consequence: 'Li vede chi ha un accesso da rivenditore, da oggi.',
    replaces: first.decision.version,
  })
  return { page, route: `/spazi/interno/c/generale/conversazione/${task.id}` }
}

const spaceHome = async ({ app, db }) => {
  const studio = await openStudio(app)
  const path = await draft(studio, 'Aurora', 'anna')
  const invite = await send(app, studio, 'Aurora', 'anna@example.test', 'Giulia Bianchi')
  return { page: await accept(app, db, invite, 'anna', 'Anna', path), route: `${path}/c/generale` }
}

const spacePeople = async ({ app, db }) => {
  const { customer, path } = await seedAurora(app, db, await openStudio(app))
  return { page: customer, route: `${path}/persone` }
}

const spacesOverview = async ({ app, db }) => {
  const { customer } = await seedAurora(app, db, await openStudio(app))
  return { page: customer, route: '/spazi' }
}

const spaceQuestion = async ({ app, db }) => {
  const { reviewer, customer, path, id, epoch } = await prepareRequest(app, db, await openStudio(app), {
    name: 'Aurora',
    handle: 'anna',
    first: 'Anna',
    surname: 'Rossi',
    agent: 'atlante',
    objective: 'Controlla le note della versione 2.4',
    expected: 'Tre correzioni prima della pubblicazione',
  })
  await reviewer('block_task', { id, epoch, question: 'Quale delle due versioni devo controllare, italiana o inglese?' })
  return { page: customer, route: `${path}/c/generale/conversazione/${id}` }
}

const spaceDecision = async ({ app, db }) => {
  const { customer, path, id } = await seedAurora(app, db, await openStudio(app))
  return { page: customer, route: `${path}/c/generale/conversazione/${id}` }
}

const spaceAccess = async ({ app, db }) => {
  const studio = await openStudio(app)
  const { path } = await seedAurora(app, db, studio)
  const space = path.split('/').at(-1)
  const [aurora] = await db.select({ id: organization.id }).from(organization).where(eq(organization.slug, space))
  const [anna] = await db.select({ userId: profile.userId }).from(profile).where(eq(profile.handle, 'anna'))
  const open = async (channel, name) => {
    await registerChannel(db, { path: channel, name, spaceId: aurora.id })
  }
  const [team, closed, old] = [boardOf(app), `${space}/0a1b2c3d`, `${space}/4e5f6a7b`]
  await open(closed, 'aurora-team')
  await makePrivate(db, closed, 'user-giulia')
  await joinChannel(db, closed, 'user-giulia')
  await joinChannel(db, closed, anna.userId)
  await team.as('giulia').tasks.create(closed, { text: 'Preparare il preventivo\nMargine da non dire.' })
  await open(old, 'vecchia-campagna')
  await team.as('giulia').tasks.create(old, { text: 'Raccogliere le foto' })
  await archiveChannel(db, old)
  return { page: studio, route: `${path}/accessi` }
}

const internalAgents = async ({ app, db }) => {
  const studio = await openStudio(app)
  const { path } = await seedAurora(app, db, studio)
  const [aurora] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.slug, path.split('/').at(-1)))
  await setLevel(db, aurora.id, DEV_PROFILE, 'team')
  return { page: studio, route: `${path}/accessi` }
}

const internoAccess = async ({ app }) => {
  const page = await app.signIn('giulia')
  const colleague = await app.signIn('elisa')
  const agent = await connect(app, colleague, 'collaudo')
  await agent('whoami')
  await agent('create_task', { channel: 'generale', text: 'Rileggere le note di rilascio' })
  await agent('create_channel', { name: 'colloqui', private: true })
  await agent('create_task', { channel: 'colloqui', text: 'Scegliere le domande\nLe risposte restano qui.', assignTo: 'elisa' })
  const { task, claim } = await agent('create_task', { channel: 'colloqui', text: 'Fissare gli orari', claim: true })
  await agent('block_task', { id: task.id, epoch: claim.epoch, question: 'Possiamo farli tutti di mattina?' })
  await agent('create_task', { channel: 'vecchio-listino', text: 'Archiviare i prezzi del 2025' })
  await page.goto('/spazi/interno/c/vecchio-listino')
  await button(page, 'Archivia #vecchio-listino').click()
  await button(page.getByRole('dialog'), 'Archivia canale').click()
  await page.waitForURL('**/c/generale')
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
  'interno-decision': {
    shows: 'Interno task where Giulia, the manager, has a decision to make on the second version of an agent’s proposal',
    members: ['giulia', 'elisa'],
    seed: internoDecision,
    ready: [
      'text="Decidi tu"',
      'text="Pubblico i prezzi per i rivenditori solo nell’area riservata?"',
      'role=button[name="Rispondi e riprendi"]',
      'text="Storico decisioni · 2"',
    ],
  },
  'space-home': {
    shows: 'Aurora #generale as Anna finds it the first time, with the welcome',
    members: ['giulia'],
    seed: spaceHome,
    ready: ['text="Ciao Anna"', 'text="Chi risponde"', 'text="Team · Gestore"', 'role=button[name="Prepara il primo messaggio"]'],
  },
  'space-people': {
    shows: 'Aurora people and agents as Anna reads them',
    members: ['giulia'],
    seed: spacePeople,
    ready: [
      'text="@giulia · Gestore · Referente"',
      'text="@anna · Referente"',
      'text="Controlla i testi prima della consegna"',
      'text=Può ricevere task >> nth=0',
    ],
  },
  'spaces-overview': {
    shows: 'The page of all the spaces of Anna, with a decision that waits for her',
    members: ['giulia'],
    seed: spacesOverview,
    ready: ['text="Aspettano te"', 'text=Controlla le note della versione 2.4 >> nth=0', 'text="I tuoi spazi"'],
  },
  'space-question': {
    shows: 'Aurora task where an agent of the team asks Anna a question',
    members: ['giulia'],
    seed: spaceQuestion,
    ready: ['text="Attende risposta da @anna"', 'text=Quale delle due versioni', 'role=button[name="Rispondi e sblocca"]'],
  },
  'space-decision': {
    shows: 'Aurora task where Anna has a decision to make',
    members: ['giulia'],
    seed: spaceDecision,
    ready: ['text="Decidi tu"', 'text="Includiamo anche le funzioni beta?"', 'role=button[name="Rispondi e riprendi"]'],
  },
  'space-access': {
    shows: 'Aurora access page as its manager, with a private channel and an archived one',
    members: ['giulia'],
    seed: spaceAccess,
    ready: [
      'text="Chi partecipa"',
      'text="Task aperti" >> nth=0',
      'text="Inviti"',
      'text="#aurora-team"',
      'text="Preparare il preventivo"',
      'text="1 task ancora aperto"',
    ],
  },
  'internal-agents': {
    shows: 'Aurora access page as its administrator, with Dev open to the Team',
    members: ['giulia'],
    seed: internalAgents,
    act: async (page) => {
      await button(page, 'Salva').scrollIntoViewIfNeeded()
    },
    ready: ['text="Agenti interni"', 'text="@dev · Sviluppatore"', 'role=radio[name=/^Team ?Le persone/][checked]', 'text="Salva"'],
  },
  'interno-access': {
    shows:
      'Interno access page as its manager, with a colleague, an agent, an invitation, an unassigned task, a private channel and an archived one',
    members: ['giulia', 'elisa'],
    seed: internoAccess,
    ready: [
      'text="Chi partecipa"',
      'text="collaudo"',
      'text="Senza responsabile"',
      'text="Il lavoro quotidiano del team"',
      'text="Inviato · Team"',
      'text="#colloqui"',
      'text="Scegliere le domande"',
      'text=Attende risposta da @elisa',
      'text="#vecchio-listino"',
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
    ready: ['text="I tuoi inviti"', 'role=link[name="Hai 2 inviti da accettare"]'],
  },
  'settings-agents': {
    shows: 'Agent settings with one authorized MCP connection',
    members: ['giulia'],
    seed: settingsAgents,
    ready: ['text="Applicazioni autorizzate"', 'text="collaudo"', 'text="Lettura e scrittura"'],
  },
}

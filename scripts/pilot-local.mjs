import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'

import { closeAll } from '../lib/testing/cleanup.mjs'
import { testDatabase } from '../lib/testing/database.mjs'
import { localDatabase } from '../lib/testing/local-database.mjs'
import { connect } from '../lib/testing/web/agent.mjs'
import { accept, button, draft, send } from '../lib/testing/web/space-fixtures.mjs'
import { openWorkspace } from '../lib/testing/web/workspace.mjs'

const exit = Promise.withResolvers()
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    exit.resolve()
  })
}
const resources = []
const onClose = (close) => {
  resources.push(close)
}

const prepare = async (app, db, studio, { name, handle, first, surname, agent, objective, expected }) => {
  const path = await draft(studio, name, handle)
  const reviewer = await connect(app, await studio.context().newPage(), 'revisione', {
    space: name,
    purpose: 'Controlla i testi prima della consegna',
  })
  const identity = await reviewer('whoami')
  assert.equal(identity.space.name, name)
  const invite = await send(app, studio, `${handle}@example.test`, 'Giulia Bianchi')
  const customer = await accept(app, db, invite, handle, first, path, { surname })
  const writer = await connect(app, await customer.context().newPage(), agent, { purpose: `Prepara le richieste di ${first}` })
  const { task } = await writer('create_task', {
    channel: identity.space.channel,
    assignTo: identity.you.handle,
    text: objective,
    expectedResult: expected,
    idempotencyKey: `pilot-${handle}`,
  })
  assert.ok(task?.id)
  const { claim } = await reviewer('claim_task', { id: task.id })
  assert.ok(claim)
  return { writer, reviewer, assignee: identity.you.handle, id: task.id, epoch: claim.epoch, path }
}

const revisedQuestion = 'Posso limitare le tre correzioni alle funzioni già disponibili?'
const outcome = {
  unavailable: 'Incarico non disponibile per Revisione. Controlla gli accessi e il responsabile.',
  waiting: 'Revisione attende la decisione di Anna. Apri Aurora e rispondi nella scheda della decisione.',
  revised: 'Revisione ha inviato una proposta più circoscritta. Anna può valutarla nello stesso thread.',
  stopped: 'Il caso dimostrativo si ferma qui. Il lavoro resta sospeso.',
  delivered: 'Revisione ha consegnato le tre correzioni. Anche Atlante ha letto il risultato in Aurora.',
  done: 'Il lavoro è concluso. Nessuna nuova consegna.',
}

const askAgain = async ({ reviewer, id }, { epoch }) => {
  const changed = await reviewer('block_task', {
    id,
    epoch,
    replaces: 1,
    reason: revisedQuestion,
    resourceOwner: 'client',
    consequence: 'Le funzioni beta resteranno fuori dalla bozza.',
  })
  return changed.decision?.version === 2 ? 'revised' : 'unavailable'
}

const activeClaim = async ({ reviewer, id, assignee }, task) => {
  if (task.state === 'ready') {
    const { claim } = await reviewer('claim_task', { id })
    return claim
  }
  return task.state === 'claimed' && task.claimedBy === assignee ? { epoch: task.epoch } : null
}

const proposal = ({ version, choice }) => {
  const third =
    version === 1 && choice === 'accept'
      ? '3. Distingui le funzioni beta con un titolo dedicato.'
      : '3. Tieni separate le sole funzioni già disponibili.'
  return `Proposta di esempio per la versione 2.4\n1. Apri con il beneficio per chi legge.\n2. Sostituisci “implementazione” con “novità”.\n${third}`
}

const deliver = async (request, task, decision) => {
  const claim = await activeClaim(request, task)
  if (!claim) {
    return 'unavailable'
  }
  const { reviewer, writer, id } = request
  const result = proposal(decision)
  const delivered = await reviewer('complete_task', { id, epoch: claim.epoch, result })
  if (delivered.task?.task?.state !== 'completed') {
    return 'unavailable'
  }
  const read = await writer('read_thread', { id })
  return read.root?.task?.result === result ? 'delivered' : 'unavailable'
}

const readDecision = async ({ reviewer, id, assignee }) => {
  const { root, decision } = await reviewer('read_thread', { id })
  const readable = root?.task && root.id === id && root.task.assignee === assignee && decision?.decider === 'anna'
  return readable ? { task: root.task, decision } : null
}

const advance = async (request) => {
  const current = await readDecision(request)
  if (!current) {
    return 'unavailable'
  }
  const { task, decision } = current
  if (task.state === 'completed') {
    return 'done'
  }
  if (decision.status === 'waiting' && !decision.expired) {
    return 'waiting'
  }
  if (decision.status === 'revision' && decision.version === 1 && task.state === 'blocked') {
    return await askAgain(request, task)
  }
  if (decision.status !== 'resumed' || !['accept', 'limit'].includes(decision.choice)) {
    return 'stopped'
  }
  return await deliver(request, task, decision)
}

const exerciseDecision = async (app, a) => {
  const page = await app.openPage()
  const link = `${a.path}/conversazione/${a.id}`
  await page.goto(link)
  await page.waitForURL('**/sign-in?spazio=*')
  await app.enterCode(page, 'anna')
  await page.waitForURL(app.origin + link)
  assert.equal(await advance(a), 'waiting')
  await page.getByText('Chiedi modifiche', { exact: true }).click()
  await page.getByLabel('Cosa va cambiato?').fill('Escludi le funzioni beta.')
  await button(page, 'Invia modifiche').click()
  await page.getByText('Serve una nuova proposta da', { exact: false }).waitFor()
  assert.equal(await advance(a), 'revised')
  await page.getByRole('heading', { name: revisedQuestion }).waitFor()
  assert.equal(await advance(a), 'waiting')
  await page.getByText('Confermo la proposta', { exact: true }).click()
  await button(page, 'Rispondi e riprendi').click()
  await page.getByText('Da prendere', { exact: true }).waitFor()
  assert.equal(await advance(a), 'delivered')
  await page.getByRole('heading', { name: 'Risultato consegnato' }).waitFor()
  assert.equal(await advance(a), 'done')
  console.log('Verificati attesa, nuova proposta, conferma umana e lettura della consegna via MCP.')
}

const explore = async (a) => {
  console.log('Dopo la risposta di Anna, premi Invio qui per far avanzare Revisione sulla sola bozza di Aurora.')
  console.log('Con Ctrl+C chiudi i servizi e rimuovi i dati del pilota.')
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  prompt.on('SIGINT', () => {
    exit.resolve()
  })
  let advancing = false
  let step = Promise.resolve()
  const takeStep = async () => {
    advancing = true
    try {
      console.log(outcome[await advance(a)])
    } catch {
      console.log(outcome.unavailable)
    } finally {
      advancing = false
    }
  }
  prompt.on('line', () => {
    if (!advancing) {
      step = takeStep()
    }
  })
  await exit.promise
  prompt.close()
  await step
}

const runPilot = async () => {
  process.env.TEST_DATABASE_URL = await localDatabase(onClose)
  const { db, url } = await testDatabase({ onClose })
  const app = await openWorkspace({
    db,
    databaseUrl: url,
    members: ['giulia'],
    production: false,
    debug: false,
    onClose,
  })
  await db.query(`update profile set "firstName"='Giulia', "lastName"='Bianchi' where handle='giulia'`)
  console.log('Preparo due spazi di prova con Next.js, Vercel Board, Emulate e Chromium locali…')
  const studio = await app.signIn('giulia')
  const a = await prepare(app, db, studio, {
    name: 'Aurora',
    handle: 'anna',
    first: 'Anna',
    surname: 'Rossi',
    agent: 'atlante',
    objective: 'Controlla le note della versione 2.4',
    expected: 'Tre correzioni prima della pubblicazione',
  })
  const decision = await a.reviewer('block_task', {
    id: a.id,
    epoch: a.epoch,
    reason: 'Includiamo anche le funzioni beta?',
    consequence: 'Il team le leggerà nella bozza condivisa.',
    resourceOwner: 'client',
  })
  assert.equal(decision.decision.decider, 'anna')
  const b = await prepare(app, db, studio, {
    name: 'Boreale',
    handle: 'carla',
    first: 'Carla',
    surname: 'Marini',
    agent: 'atlante',
    objective: 'Rivedi il titolo della guida “Passi per cominciare”',
    expected: 'Un titolo più breve',
  })
  const delivery = await b.reviewer('complete_task', {
    id: b.id,
    epoch: b.epoch,
    result: 'Proposta per la guida di Boreale · “Primi passi”.',
  })
  assert.equal(delivery.task.task.state, 'completed')
  const crossReads = await Promise.all([
    a.writer('read_thread', { id: b.id }),
    b.writer('read_thread', { id: a.id }),
    b.reviewer('read_thread', { id: a.id }),
    a.reviewer('read_thread', { id: b.id }),
  ])
  for (const { error } of crossReads) {
    assert.equal(error.code, 'not_found')
  }
  console.log(
    [
      '',
      'T-Board · pilota locale pronto',
      `Team     giulia@example.test   ${app.origin}/spazi`,
      `Aurora   anna@example.test     ${app.origin}${a.path}/conversazione/${a.id}   · decisione di Anna`,
      `Boreale  carla@example.test    ${app.origin}${b.path}/conversazione/${b.id}   · consegna di Revisione`,
      `Posta e codici OTP   ${app.mailbox.env.RESEND_BASE_URL}/inbox`,
      '',
      'Usa profili del browser separati per provare più ruoli. Usa solo dati fittizi.',
      'Le quattro connessioni MCP usano risposte di esempio. Nessun modello o servizio di posta esterno.',
    ].join('\n')
  )
  await (process.argv.includes('--check') ? exerciseDecision(app, a) : explore(a))
}

const errors = []
try {
  await runPilot()
} catch (error) {
  errors.push(error)
}
const failures = await closeAll(resources)
if (failures.length) {
  throw new AggregateError([...errors, ...failures], 'Chiusura del pilota incompleta')
}
if (errors.length) {
  throw errors[0]
}

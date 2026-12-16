import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testDatabase } from '../../lib/testing/database.mjs'
import { connect } from './agent.mjs'
import { workspace } from './workspace.mjs'

const { db, skip } = await testDatabase()
if (skip) throw new Error('test:web requires TEST_DATABASE_URL pointing to a disposable PostgreSQL database')

const CHOICES = ['Canale', 'Assegna a', 'Priorità']

async function checkChoices(page, dialog) {
  await page.evaluate(() => document.fonts.ready)
  for (const name of CHOICES) {
    const control = await dialog.getByRole('combobox', { name, exact: true }).evaluate((field) => {
      const box = field.getBoundingClientRect()
      const icons = field.querySelectorAll('svg')
      const arrow = icons[icons.length - 1].getBoundingClientRect()
      let text = -Infinity
      const range = document.createRange()
      const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (!node.textContent.trim()) continue
        range.selectNodeContents(node)
        const visible = node.parentElement.getBoundingClientRect().right
        for (const rect of range.getClientRects()) text = Math.max(text, Math.min(rect.right, visible))
      }
      return {
        inside: box.left >= 0 && box.right <= innerWidth,
        padding: box.right - arrow.right,
        gap: arrow.left - text,
        offset: (box.top + box.bottom - arrow.top - arrow.bottom) / 2,
      }
    })
    assert(control.inside && control.padding >= 12 && control.gap >= 8 && Math.abs(control.offset) <= 1, name + ' ' + JSON.stringify(control))
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
}

test(
  'a human plans, two independent MCP clients hand off after a decision and the same project reaches 100%',
  { timeout: 180_000 },
  async (t) => {
    const app = await workspace(t, db)
    const page = await app.signIn('giulia')
    const editor = await connect(app, page, 'editor')
    const auditor = await connect(app, await app.openPage(), 'auditor', { login: (page) => app.enterCode(page, 'elisa') })
    await Promise.all([editor('get_briefing'), auditor('get_briefing')])
    const button = (name, root = page) => root.getByRole('button', { name, exact: true }).first()
    const modal = page.getByRole('dialog')
    await page.goto('/c/generale')
    await button('Nuovo task').click()
    const step = modal.getByLabel(/^(Cosa c’è da fare\?|Passaggio \d+)$/)
    await step.waitFor()
    for (const width of [1440, 320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await checkChoices(page, modal)
    }

    async function assign(text, name) {
      await step.fill(text)
      await modal.getByRole('combobox', { name: 'Assegna a', exact: true }).click()
      await page.getByRole('option', { name: new RegExp(name + ' via') }).click()
    }
    await assign('Preparare le note', 'editor')
    await modal.getByLabel('Progetto', { exact: true }).fill('Rilascio')
    await button('Aggiungi passaggio', modal).click()
    await assign('Verificare le note', 'auditor')
    await button('Crea 2 task', modal).click()
    await page.getByLabel('Dettagli task').first().waitFor()

    const [first, second] = await Promise.all([editor('get_briefing'), auditor('get_briefing')])
    const { id } = first.assigned[0]
    assert.equal(first.assigned[0].state, 'ready')
    assert.equal(second.assigned[0].state, 'waiting')
    assert.equal((await auditor('claim_task', { id })).error.code, 'task_assigned')
    const { claim } = await editor('claim_task', { id })
    const blocked = await editor('block_task', {
      id,
      epoch: claim.epoch,
      reason: 'Confermi la data?',
      askOwner: true,
      kind: 'awaiting_approval',
    })
    assert.equal(blocked.notification.owner, 'giulia')
    const answer = 'Confermo venerdì'
    const before = (await editor('get_briefing')).inbox.cursor
    await button('Rispondi e sblocca').click()
    await modal.getByRole('textbox').fill(answer)
    await button('Rispondi e sblocca', modal).click()
    await modal.waitFor({ state: 'hidden' })
    await page.getByRole('article').getByText(answer, { exact: true }).first().waitFor()
    assert.equal((await editor('wait_for_inbox', { after: before, timeoutSeconds: 10 })).item.thread, id)
    assert.equal((await editor('read_thread', { id })).replies.at(-1).text, answer)

    const next = await editor('claim_task', { id })
    assert.equal((await editor('complete_task', { id, epoch: claim.epoch, result: 'Obsoleto' })).error.code, 'claim_lost')
    const result = 'Note consegnate'
    await editor('complete_task', { id, epoch: next.claim.epoch, result })
    const { item } = await auditor('wait_for_inbox', { after: second.inbox.cursor, timeoutSeconds: 10 })
    assert.equal(item.unreadTask, 'ready')
    assert.equal(item.thread, second.assigned[0].id)
    const review = { id: item.thread }
    assert.equal((await auditor('read_thread', review)).dependencies[0].result, result)
    const active = await auditor('claim_task', review)
    await auditor('complete_task', { ...review, epoch: active.claim.epoch, result: 'Approvate' })
    await page.getByText(result, { exact: true }).first().waitFor()
    await button('Chiudi conversazione').click()
    await button('Progetti').click()
    await page.getByRole('button', { name: /Rilascio 100%/ }).click()
    const task = page.getByRole('button', { name: /Verificare le note/ }).first()
    await task.focus()
    await task.press('Enter')
    const panel = page.getByRole('complementary', { name: 'Conversazione' })
    await panel.getByText('Approvate', { exact: true }).last().waitFor()
    assert(await panel.evaluate((node) => node.contains(document.activeElement)))
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    assert(await task.evaluate((node) => node === document.activeElement))
    const tasks = await editor('list_tasks', { compact: true, state: 'all', project: 'Rilascio' })
    assert.equal(tasks.pageProgress.progress, 100)
    assert.equal(tasks.tasks.length, 2)
    await db.query(`insert into space_channel (path, name, "organizationId")
      select 'practice-archive-client-' || i, 'Archive ' || i, 'interno' from generate_series(1,180) i`)
    const routes = ['activity', 'inbox', 'follows', 'follows/' + id, 'schedules', 'tasks', 'search?q=note']
    const responses = await Promise.all(routes.map((path) => page.request.get('/api/' + path)))
    assert.deepEqual(responses.map((response) => response.status()), routes.map(() => 200))
    const [activity, inbox, , follows, , dashboard, search] = await Promise.all(responses.map((response) => response.json()))
    assert.equal(follows, true)
    assert.ok(inbox.items.some((entry) => entry.thread === id))
    assert.equal(dashboard.channelRequired, true)
    assert.equal(search.channelRequired, true)
    const update = await editor('post_message', { channel: 'practice-archive-client-180', text: 'Una novità per @giulia' })
    assert.ok(update.message?.id)
    const changes = await page.request.get('/api/activity', { params: { after: activity.cursor } })
    assert.equal((await changes.json()).changed, true)
    const updated = await (await page.request.get('/api/inbox')).json()
    assert.equal(updated.items[0].thread, update.message.id)
    assert.deepEqual(app.errors, [])
  },
)

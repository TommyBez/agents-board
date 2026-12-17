import { test } from 'node:test'
import assert from 'node:assert/strict'
import { board } from '@vercel/board'
import { local } from '@vercel/board/backend-local'
import { testDatabase } from '../testing/database.mjs'
import { inspectSpaces, mapExistingChannels } from './inventory.ts'
import { channelAccess, INTERNAL_SCOPE, registerInternalChannels } from '../channels/visibility.ts'

test('the inventory and the upgrade preserve legacy content and private, archived and OAuth boundaries', async (t) => {
  const backend = local({ memory: true })
  t.after(() => backend.close())
  const team = board({ backend })
  const by = team.as('sara')
  const file = await by.upload({ name: 'allegato.txt', data: new Blob(['una bozza']) })
  const message = await by.post('progetto', { text: 'Una proposta', attachments: [file], noSync: true })
  await by.reply(message.id, { text: 'Una risposta', noSync: true })
  await by.tasks.create('progetto', { text: 'Una prova', noSync: true })
  for (const name of ['generale', 'privato', 'archivio', 'da-capire']) await by.post(name, { text: 'Un messaggio', noSync: true })
  let before
  const { db } = await testDatabase({
    beforeSpaces: async (db) => {
      await db.query(`insert into "user" (id,name,email,"emailVerified") values ('s','sara','s@example.test',true),('l','leo','l@example.test',true);
      insert into "oauthClient" (id,"clientId",name,"redirectUris") values ('gr','gr','Editor','[]');
      insert into "oauthConsent" (id,"clientId","userId",scopes,"createdAt","updatedAt") values ('grant','gr','s','["board:read"]',now(),now());
      insert into mcp_agent_identity (profile,"userId","agentName","clientId") values ('editor--sara','s','editor','gr');
      insert into private_channel (path,"ownerUserId") values ('privato','s');
      insert into channel_member (path,"userId") values ('privato','s');
      insert into archived_channel (path,"archivedBy") values ('archivio','s')`)
      before = await inspectSpaces(db, team, true)
      assert.equal(before.migrated, false)
      assert.equal(before.channels.find((c) => c.path === 'privato').status, 'restricted')
      await assert.rejects(mapExistingChannels(db, before, ['progetto']))
    },
  })
  assert.deepEqual([before.accounts, before.grants, before.agents, before.privateMembers], [2, 1, 1, 1])
  assert.deepEqual(
    before.channels.find((c) => c.path === 'progetto'),
    { path: 'progetto', status: 'unclassified', present: true, private: false, archived: false, messages: 3, files: 1, tasks: 1 },
  )
  const inventory = await inspectSpaces(db, team)
  assert.equal(inventory.migrated, true)
  assert.equal(inventory.channels.find((c) => c.path === 'generale').status, 'internal')
  assert.equal(inventory.channels.find((c) => c.path === 'privato').status, 'internal')
  assert.equal(inventory.channels.find((c) => c.path === 'progetto').status, 'unclassified')
  const visible = async (id, clientId) => [...(await channelAccess(db, id, { ...INTERNAL_SCOPE, clientId })).allowed].sort()
  assert.deepEqual(await visible('s'), ['generale', 'privato'])
  assert.deepEqual(await visible('s', 'gr'), await visible('s'))
  assert.deepEqual(await visible('l'), ['generale'])
  assert.deepEqual(await visible('l', 'gr'), [])
  assert.equal((await db.query('select "organizationId" from mcp_agent_identity')).rows[0].organizationId, 'interno')
  await assert.rejects(mapExistingChannels(db, inventory, ['progetto', 'ignoto']))
  await assert.rejects(mapExistingChannels(db, inventory, ['privato']))
  await mapExistingChannels(db, inventory, ['progetto'])
  assert.deepEqual(await visible('s', 'gr'), ['generale', 'privato', 'progetto'])
  assert.deepEqual(await visible('l'), ['generale', 'progetto'])
  const after = await inspectSpaces(db, team, true)
  const footprint = (report) =>
    report.channels.map(({ path, messages, tasks, files, archived, private: priv }) => ({ path, messages, tasks, files, archived, priv }))
  assert.deepEqual(footprint(after), footprint(before))
  assert.deepEqual(after.schedules, before.schedules)
  const reserved = 's-' + 'a'.repeat(24)
  await by.post(reserved, { text: 'Riservato', noSync: true })
  await registerInternalChannels(db, [reserved])
  assert.equal((await db.query('select 1 from space_channel where path=$1', [reserved])).rowCount, 0)
  await assert.rejects(db.query(`insert into space_channel (path,"organizationId") values ($1,'interno')`, [reserved]), {
    constraint: 'channel_namespace',
  })
  assert.equal((await channelAccess(db, 's', INTERNAL_SCOPE)).canRead(reserved), false)
  const conflict = await inspectSpaces(db, team)
  assert.equal(conflict.channels.find((c) => c.path === reserved).status, 'conflict')
  await assert.rejects(mapExistingChannels(db, conflict, ['da-capire']))
  assert.deepEqual(await visible('l'), ['generale', 'progetto'])
})

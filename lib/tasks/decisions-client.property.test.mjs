import { decisionSequences } from '../testing/decision-sequences.mjs'
import { addClient, addColleague, createPilot } from '../testing/spaces.mjs'

await decisionSequences(import.meta.url, 'a client space', async (db) => {
  const { studio, space, customer, path } = await createPilot(db, 'Aurora', 'capo', 'anna')
  const substitute = await addClient(db, space, 'elena')
  return {
    space,
    channel: path,
    side: 'client',
    author: await addClient(db, space, 'dario'),
    requester: await addColleague(db, space, 'nico'),
    manager: studio,
    colleague: await addColleague(db, space, 'olga'),
    contacts: [customer, substitute],
    outsider: substitute.handle,
  }
})

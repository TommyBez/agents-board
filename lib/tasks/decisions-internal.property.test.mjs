import { decisionSequences } from '../testing/decision-sequences.mjs'
import { createMember, INTERNO } from '../testing/workspace.mjs'

await decisionSequences(import.meta.url, 'Interno', async (db) => {
  const person = async (handle, options) => ({ userId: await createMember(db, handle, options), handle })
  const manager = await person('giulia', { manager: true })
  const colleague = await person('marta')
  return {
    space: INTERNO,
    channel: 'prodotto',
    side: 'team',
    author: await person('bruno'),
    requester: await person('luca'),
    manager,
    colleague,
    contacts: [manager],
    outsider: colleague.handle,
  }
})

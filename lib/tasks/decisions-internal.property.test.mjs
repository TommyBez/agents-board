import { decisionSequences } from '../testing/decision-sequences.mjs'
import { createMember, INTERNAL_SPACE } from '../testing/workspace.mjs'

decisionSequences(import.meta.url, 'Internal', async (db) => {
  const person = async (handle, options) => ({ userId: await createMember(db, handle, options), handle })
  const manager = await person('giulia', { manager: true })
  const colleague = await person('marta')
  return {
    space: INTERNAL_SPACE,
    channel: 'product',
    side: 'team',
    author: await person('bruno'),
    requester: await person('luca'),
    manager,
    colleague,
    contacts: [manager],
    outsider: colleague.handle,
  }
})

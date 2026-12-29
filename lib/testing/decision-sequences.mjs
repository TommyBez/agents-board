import { testSequences } from './sequences.mjs'

export const decisionSequences = (file, where, prepare) => {
  testSequences(
    file,
    `any sequence of requests, answers, withdrawals, failures and changes keeps the rules of a decision, in ${where}`,
    { seed: 6, numRuns: 200 },
    async (track) => {
      const { decisionProperty } = await import('./decision-commands.mjs')
      return await decisionProperty(prepare, track)
    }
  )
}

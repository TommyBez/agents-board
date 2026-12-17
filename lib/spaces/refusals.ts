export type SpaceRefusalCode = 'decision_stale' | 'claim_not_held' | 'question_invalid' | 'assignment_too_long'

export class SpaceRefusal extends Error {
  constructor(readonly code: SpaceRefusalCode) {
    super(code)
    this.name = 'SpaceRefusal'
  }
}

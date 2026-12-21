export type SpaceRefusalCode = 'decision_stale' | 'claim_not_held' | 'question_invalid' | 'assignment_too_long'

export class SpaceRefusalError extends Error {
  readonly code: SpaceRefusalCode

  constructor(code: SpaceRefusalCode) {
    super(code)
    this.code = code
    this.name = 'SpaceRefusalError'
  }
}

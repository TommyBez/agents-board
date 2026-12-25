export class UserError extends Error {
  override name = 'UserError'
}

export type Assert<Reason extends unknown[]> = (condition: boolean | object | null | undefined, ...reason: Reason) => asserts condition

export const orThrow =
  <Reason extends unknown[]>(failure: (...reason: Reason) => Error): Assert<Reason> =>
  (condition, ...reason) => {
    if (condition === false || condition === null || condition === undefined) {
      throw failure(...reason)
    }
  }

export const demand: Assert<[message: string]> = orThrow((message) => new UserError(message))

export const refuse = (problem: string | null): void => {
  if (problem !== null) {
    throw new UserError(problem)
  }
}

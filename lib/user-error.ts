export class UserError extends Error {
  override name = 'UserError'
}

export const demand: (condition: boolean | object | null | undefined, message: string) => asserts condition = (condition, message) => {
  if (condition === false || condition === null || condition === undefined) {
    throw new UserError(message)
  }
}

export const refuse = (problem: string | null): void => {
  if (problem !== null) {
    throw new UserError(problem)
  }
}

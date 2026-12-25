export class UserError extends Error {
  override name = 'UserError'
}

export const demand: (condition: boolean | object | null | undefined, message: string) => asserts condition = (condition, message) => {
  if (condition === false || condition === null || condition === undefined) {
    throw new UserError(message)
  }
}

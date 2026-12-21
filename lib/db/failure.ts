import { DrizzleQueryError } from 'drizzle-orm'

export const databaseFailure = (error: unknown): unknown => (error instanceof DrizzleQueryError && error.cause ? error.cause : error)

export const failureMessage = (error: unknown): unknown => {
  const failure = databaseFailure(error)
  return failure instanceof Error ? failure.message : failure
}

import { DrizzleQueryError } from 'drizzle-orm'

export const databaseFailure = (error: unknown): unknown => (error instanceof DrizzleQueryError && error.cause ? error.cause : error)

export const failureMessage = (error: unknown): unknown => {
  const failure = databaseFailure(error)
  return failure instanceof Error ? failure.message : failure
}

const UNIQUE_VIOLATION = '23505'

export const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Error && error.cause instanceof Error && 'code' in error.cause && error.cause.code === UNIQUE_VIOLATION

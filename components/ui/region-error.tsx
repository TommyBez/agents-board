'use client'

import { catchError, type ErrorInfo } from 'next/error'
import { ErrorNote } from './error-note'

function Fallback({ label }: { label?: string }, { retry }: ErrorInfo) {
  return label ? <ErrorNote error={`Impossibile caricare ${label}.`} retry={retry} /> : null
}

export const RegionError = catchError(Fallback)

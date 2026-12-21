'use client'

import { catchError } from 'next/error'
import type { ErrorInfo } from 'next/error'

import { ErrorNote } from './error-note'

const Fallback = ({ label }: { label?: string }, { retry }: ErrorInfo) =>
  label !== undefined && <ErrorNote error={`Impossibile caricare ${label}.`} retry={retry} />

export const RegionError = catchError(Fallback)

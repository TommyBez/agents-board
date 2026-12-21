'use client'

import { catchError } from 'next/error'
import type { ErrorInfo } from 'next/error'

import { ErrorNote } from './error-note'

const Fallback = ({ label }: { label?: string }, { retry }: ErrorInfo) =>
  label ? <ErrorNote error={`Impossibile caricare ${label}.`} retry={retry} /> : null

export const RegionError = catchError(Fallback)

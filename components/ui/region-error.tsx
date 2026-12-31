'use client'

import { catchError } from 'next/error'
import type { ErrorInfo } from 'next/error'

import { ErrorNote } from './error-note'

const Fallback = ({ label }: { label?: string }, { retry }: ErrorInfo) =>
  label !== undefined && <ErrorNote error={`Couldn’t load ${label}.`} retry={retry} />

export const RegionError = catchError(Fallback)

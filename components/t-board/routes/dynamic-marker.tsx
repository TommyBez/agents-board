import 'server-only'
import { connection } from 'next/server'
import { Suspense } from 'react'

export const DynamicMarker = () => <Suspense fallback={null}>{connection().then(() => null)}</Suspense>

export const EmptyPage = () => null

'use client'

import { startTransition, useActionState, type FormEvent } from 'react'

// React resets uncontrolled fields on a form action even when validation fails.
export function useFormAction<State>(action: (formData: FormData) => Promise<State>) {
  const [state, dispatch, isPending] = useActionState((_: State | null, formData: FormData) => action(formData), null)
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    startTransition(() => dispatch(formData))
  }
  return [state, onSubmit, isPending] as const
}

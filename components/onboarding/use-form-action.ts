'use client'

import { startTransition, useActionState, type FormEvent } from 'react'

/**
 * useActionState for forms whose fields must survive a failed submit. A plain <form action> makes
 * React reset uncontrolled fields after every submission, which wipes the input when validation fails.
 */
export function useFormAction<State>(action: (state: State | null, formData: FormData) => Promise<State>) {
  const [state, dispatch, isPending] = useActionState(action, null)
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    startTransition(() => dispatch(formData))
  }
  return [state, onSubmit, isPending] as const
}

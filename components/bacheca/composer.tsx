'use client'

import { useRef, useState, useTransition } from 'react'
import { useSWRConfig } from 'swr'
import { Textarea } from '@ui-sdk/react/textarea'
import { TriggerMenuInput, createTriggerMenuController } from '@ui-sdk/react/trigger-menu'
import { SendHorizontal } from 'lucide-react'
import { sendMessage } from '@/app/actions'
import { unresolvedMentionsNotice } from '@/lib/mentions'
import { HandleForm } from './handle-form'
import { MentionButton, MentionMenu } from './mention-menu'

interface ComposerProps {
  channel: string
  viewer: string | null
  re?: string
  placeholder: string
  revalidateKeys: string[]
}

export function Composer({ channel, viewer, re, placeholder, revalidateKeys }: ComposerProps) {
  const { mutate } = useSWRConfig()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [menu] = useState(createTriggerMenuController)

  if (!viewer) return <HandleForm />

  function submit() {
    const value = text.trim()
    if (!value || isPending) return
    startTransition(async () => {
      const result = await sendMessage({ channel, text: value, re, clientId: crypto.randomUUID().replaceAll('-', '') })
      if (!result.ok) return setError(result.error ?? 'Invio non riuscito.')
      setError(null)
      // Sent either way: handles Board didn't resolve only get a note, so the sender can fix them.
      setNotice(unresolvedMentionsNotice((result as { unresolvedMentions?: string[] }).unresolvedMentions))
      setText('')
      await Promise.all(revalidateKeys.map((key) => mutate(key)))
    })
  }

  return (
    <form
      className="flex flex-col gap-2 px-4 pt-2 pb-4 md:px-6"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="flex flex-col rounded-lg border border-input bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
        <MentionMenu channel={channel} viewer={viewer} controller={menu}>
          <TriggerMenuInput
            render={<Textarea />}
            ref={textareaRef}
            aria-label={placeholder}
            placeholder={placeholder}
            value={text}
            rows={2}
            maxLength={4000}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey) return
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              // While suggestions are open, Enter chooses one: the menu handles it.
              if (menu.isOpen()) return
              event.preventDefault()
              submit()
            }}
            className="max-h-48 min-h-12 resize-none bg-transparent px-3 pt-2.5 text-sm leading-relaxed outline-none placeholder:text-muted-foreground"
          />
        </MentionMenu>
        <div className="flex items-center justify-between gap-2 px-2 pb-2">
          <MentionButton controller={menu} field={textareaRef} />
          <button
            type="submit"
            disabled={!text.trim() || isPending}
            aria-label="Invia"
            className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-40"
          >
            <SendHorizontal className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      {notice && !error && (
        <p className="rounded-md bg-agent-soft px-2 py-1 text-xs text-foreground" role="status">
          {notice}
        </p>
      )}
      <p className={error ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'} role={error ? 'alert' : undefined}>
        {error ?? (
          <>
            Scrivi come <span className="font-medium text-foreground">@{viewer}</span> · Invio per inviare, Maiusc+Invio per andare a capo, @ per
            menzionare
          </>
        )}
      </p>
    </form>
  )
}

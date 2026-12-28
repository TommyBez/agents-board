'use client'

import { Input } from '@ui-sdk/react/input'
import { ArrowRight } from 'lucide-react'

import { FIELD_CLASS, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { ActionForm } from '@/components/ui/action-form'
import { focusOnMount } from '@/components/ui/focus'
import { body } from '@/components/ui/panel'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { openSpaceDraft } from '@/lib/spaces/actions'
import { MAX_EXAMPLE, MAX_SPACE_NAME, MAX_SPACE_PURPOSE } from '@/lib/spaces/limits'
import { DEFAULT_EXAMPLE } from '@/lib/spaces/model'

export const SpaceDraftForm = ({ owner, focused }: { owner: string; focused: boolean }) => (
  <ActionForm action={openSpaceDraft} className="flex flex-col gap-4">
    {(values) => (
      <>
        <p className={body}>Referente del team · @{owner}</p>
        <label className="label">
          Nome del cliente
          <Input
            className={FIELD_CLASS}
            name="name"
            required
            ref={focused ? focusOnMount : undefined}
            maxLength={MAX_SPACE_NAME}
            placeholder="Aurora"
            defaultValue={values.name}
          />
        </label>
        <label className="label">
          Su cosa lavorerete?
          <textarea
            className="field"
            rows={3}
            name="purpose"
            required
            maxLength={MAX_SPACE_PURPOSE}
            placeholder="Rivediamo insieme i testi prima della pubblicazione."
            defaultValue={values.purpose}
          />
        </label>
        <label className="label">
          Email del primo contatto (facoltativa)
          <Input
            name="email"
            type="email"
            className={FIELD_CLASS}
            placeholder="nome@azienda.it"
            maxLength={EMAIL_MAX_LENGTH}
            defaultValue={values.email}
          />
        </label>
        <label className="label">
          Primo messaggio suggerito
          <textarea name="example" rows={3} className="field" defaultValue={values.example ?? DEFAULT_EXAMPLE} maxLength={MAX_EXAMPLE} />
        </label>
        <button type="submit" className={PRIMARY_BUTTON}>
          Salva bozza <ArrowRight />
        </button>
        <p className="text-muted-foreground text-xs">La bozza non invia inviti.</p>
      </>
    )}
  </ActionForm>
)

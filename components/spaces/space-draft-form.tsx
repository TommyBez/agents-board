'use client'

import { Input } from '@ui-sdk/react/input'
import { ArrowRight } from 'lucide-react'

import { FIELD_CLASS, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { ActionForm } from '@/components/ui/action-form'
import { TextArea } from '@/components/ui/text-area'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { openSpaceDraft } from '@/lib/spaces/actions'
import { MAX_EXAMPLE, MAX_SPACE_NAME, MAX_SPACE_PURPOSE } from '@/lib/spaces/limits'
import { DEFAULT_EXAMPLE } from '@/lib/spaces/model'

import { body } from './layouts'

export const SpaceDraftForm = ({ owner }: { owner: string }) => (
  <ActionForm action={openSpaceDraft} className="flex flex-col gap-4">
    <p className={body}>Referente del team · @{owner}</p>
    <label className="label">
      Nome del cliente
      <Input className={FIELD_CLASS} name="name" required maxLength={MAX_SPACE_NAME} placeholder="Aurora" />
    </label>
    <TextArea
      label="Su cosa lavorerete?"
      rows={3}
      name="purpose"
      required
      maxLength={MAX_SPACE_PURPOSE}
      placeholder="Rivediamo insieme i testi prima della pubblicazione."
    />
    <label className="label">
      Email del primo contatto (facoltativa)
      <Input name="email" type="email" className={FIELD_CLASS} placeholder="nome@azienda.it" maxLength={EMAIL_MAX_LENGTH} />
    </label>
    <TextArea label="Primo messaggio suggerito" name="example" rows={3} defaultValue={DEFAULT_EXAMPLE} maxLength={MAX_EXAMPLE} />
    <button type="submit" className={PRIMARY_BUTTON}>
      Salva bozza <ArrowRight />
    </button>
    <p className="text-muted-foreground text-xs">La bozza non invia inviti.</p>
  </ActionForm>
)

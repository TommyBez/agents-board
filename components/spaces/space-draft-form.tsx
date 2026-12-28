'use client'

import { Input } from '@ui-sdk/react/input'
import { ArrowRight } from 'lucide-react'

import { FIELD_CLASS, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { ActionForm } from '@/components/ui/action-form'
import { focusOnMount } from '@/components/ui/focus'
import { openSpaceDraft } from '@/lib/spaces/actions'
import { MAX_SPACE_NAME, MAX_SPACE_PURPOSE } from '@/lib/spaces/limits'

export const SpaceDraftForm = ({ focused }: { focused: boolean }) => (
  <ActionForm action={openSpaceDraft} className="flex flex-col gap-4">
    {(values) => (
      <>
        <label className="label">
          Nome del cliente
          <Input
            className={FIELD_CLASS}
            name="name"
            required
            ref={focused ? focusOnMount : undefined}
            maxLength={MAX_SPACE_NAME}
            defaultValue={values.name}
          />
        </label>
        <label className="label">
          Su cosa lavorerete?
          <textarea className="field" rows={3} name="purpose" required maxLength={MAX_SPACE_PURPOSE} defaultValue={values.purpose} />
        </label>
        <button type="submit" className={PRIMARY_BUTTON}>
          Crea spazio <ArrowRight />
        </button>
        <button type="submit" className="button" name="draft" value="1">
          Salva bozza
        </button>
      </>
    )}
  </ActionForm>
)

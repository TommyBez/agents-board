'use client'

import { ActionForm } from '@/components/ui/action-form'
import { formValues, keepValues } from '@/lib/action-result'
import { viaPerson } from '@/lib/mentions'
import { sideTitle } from '@/lib/spaces/model'
import type { Participant } from '@/lib/spaces/model'
import { assignTask } from '@/lib/tasks/actions'

interface ReassignFormProps {
  id: string
  assignee: string | null
  people: Participant[]
  client: string
}

const receiverLabel = ({ name, side, via }: Participant, client: string): string =>
  [name, sideTitle(side, client), via === undefined ? '' : viaPerson(via)].filter(Boolean).join(' · ')

export const ReassignForm = ({ id, assignee, people, client }: ReassignFormProps) => {
  const reassign = async (form: FormData) => await assignTask({ id, assignee: formValues(form).to ?? null, expected: assignee })
  return (
    <ActionForm action={async (form) => await keepValues(form, reassign(form))} className="mt-3 space-y-3">
      {(values) => (
        <>
          <label className="label">
            Assegna a
            <select key={values.to} name="to" required defaultValue={values.to ?? ''} className="field min-h-11">
              <option value="" disabled>
                Scegli il responsabile
              </option>
              {people.map((person) => (
                <option key={person.handle} value={person.handle}>
                  {receiverLabel(person, client)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="button small">
            Riassegna
          </button>
        </>
      )}
    </ActionForm>
  )
}

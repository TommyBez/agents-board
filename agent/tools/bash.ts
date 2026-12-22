import { defineTool } from 'eve/tools'
import { bash } from 'eve/tools/bash'

export default defineTool({
  ...bash,
  label: { start: () => 'Esegue un comando' },
})

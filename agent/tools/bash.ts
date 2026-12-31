import { defineTool } from 'eve/tools'
import { bash } from 'eve/tools/bash'

export default defineTool({
  ...bash,
  label: { start: () => 'Runs a command' },
})

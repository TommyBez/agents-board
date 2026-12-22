import path from 'node:path'

import { defineTool } from 'eve/tools'
import { editFile } from 'eve/tools/edit_file'

import { activityLabel } from '../lib/activity'

export default defineTool({
  ...editFile,
  label: { start: ({ path: file }) => activityLabel('Modifica', path.basename(file)) },
})

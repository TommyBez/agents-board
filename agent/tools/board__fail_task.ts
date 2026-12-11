import { disableTool } from 'eve/tools'

// Dev acts only in the thread the administrator opened to it, through its own tools (see tools/board__read.ts).
export default disableTool()

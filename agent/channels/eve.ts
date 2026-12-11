import { eveChannel } from 'eve/channels/eve'
import { appOnly } from '../lib/route-auth'

// The default HTTP channel (/eve/v1/session…). Nobody talks to the agent here: it works on the board.
// Only this deployment and a local dev server may call it, and the admin-only hook cancels their turns
// anyway unless they carry the administrator.
export default eveChannel({ auth: appOnly })

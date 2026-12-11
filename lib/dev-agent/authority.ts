// Who may steer the developer agent's tasks, and how to recognise them. Pure, no imports: the web app,
// the MCP server and the agent itself (agent/) all use it, and lib/dev-agent/authority.test.mjs covers it.

/**
 * The one board the app, the dispatch and the agent (its tools and its Board channel) all use: the
 * BOARD_NAME environment variable, required wherever the app or the agent talks to a remote board.
 */
export function boardName(): string {
  const name = process.env.BOARD_NAME?.trim()
  if (!name) throw new Error('BOARD_NAME is not set: name the Vercel Board the app and @dev use (`vb list` shows the team\'s boards).')
  return name
}

/** The Board profile the agent writes and claims as, and the handle people mention. */
export const DEV_PROFILE = 'dev'
/** The label the app shows a task's assignee with (Board's native `for` is what actually reserves it). */
export const ASSIGNEE_LABEL = 'assegnato'

/** What a task looks like to the callers: a Board message view, or the app's ChatTask. */
export interface DevTaskLike {
  readonly labels?: Readonly<Record<string, string>> | null
  readonly task?: { readonly for?: string | null } | null
  readonly assignee?: { readonly handle: string } | string | null
}

/** The Board actor a task is reserved for when it's Dev's: `<app principal>+dev`. */
export function devActor(appPrincipal: string): string {
  return `${appPrincipal}+${DEV_PROFILE}`
}

/** True when an actor ID (`principal+profile`) is the dev profile, whatever the principal. */
export function isDevActorId(actor: string | null | undefined): boolean {
  return typeof actor === 'string' && actor.toLowerCase().endsWith(`+${DEV_PROFILE}`)
}

/**
 * True when the task belongs to the developer agent: reserved for its actor with Board's native
 * assignment, or labelled for it by the app (tasks from before the native assignment).
 */
export function isDevTask(task: DevTaskLike | null | undefined): boolean {
  if (!task) return false
  if (isDevActorId(task.task?.for)) return true
  if (task.labels?.[ASSIGNEE_LABEL] === DEV_PROFILE) return true
  const assignee = typeof task.assignee === 'string' ? task.assignee : task.assignee?.handle
  return assignee === DEV_PROFILE
}

/**
 * Whether this user may create, assign, retry, reopen, unblock, change the needs of, complete or
 * cancel a task assigned to Dev. A task's text is instructions for whoever claims it, and Dev acts
 * with the repository: only the administrator decides what it works on.
 */
export function canManageDevTask(user: { readonly isAdmin: boolean } | null | undefined): boolean {
  return user?.isAdmin === true
}

/**
 * True when the text mentions the agent: `@dev` as people type it, or a mention the board settled to the
 * agent's actor (`@[<principal>+dev]`). `@developer`, `@dev-ops`, `foo@dev`, `@x/dev` and code don't count.
 */
export function mentionsDev(text: string): boolean {
  const withoutCode = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ')
  return /(^|[^\w@/.-])@dev(?![\w/-])/i.test(withoutCode) || /@\[[^\]]*\+dev\]/i.test(withoutCode)
}

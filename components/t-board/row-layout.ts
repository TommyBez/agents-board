const MESSAGE = 'flex min-w-0 gap-3 px-4 py-3'

export const MESSAGE_ROW = { feed: `${MESSAGE} sm:px-6`, thread: `${MESSAGE} sm:px-5` } as const
export type MessagePlace = keyof typeof MESSAGE_ROW

export const ROW_LIST = 'divide-y border-y'
export const INBOX_ROW = 'px-1 py-4 sm:px-3'
export const TASK_ROW = 'flex flex-col gap-2.5 px-2 py-3.5 @2xl:flex-row @2xl:items-center @2xl:gap-4 @2xl:px-3'

export const KANBAN_WIDTH = 896
export const KANBAN = 'flex snap-x items-start gap-3 overflow-x-auto pb-4 @4xl:grid @4xl:grid-cols-4'
export const KANBAN_LANE =
  'min-h-36 w-[min(77vw,258px)] min-w-0 shrink-0 snap-start space-y-2.5 rounded-2xl bg-[#f5f6fa] p-2.5 @4xl:w-auto'

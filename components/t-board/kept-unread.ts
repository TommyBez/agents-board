export type InboxClientEvent = { type: 'read'; id: string } | { type: 'read-all'; space: string }

type Listener = (event: InboxClientEvent) => void

const listeners = new Set<Listener>()

export const keptUnread = new Set<string>()

export const notifyInbox = (event: InboxClientEvent) => {
  for (const listener of listeners) {
    listener(event)
  }
}

export const subscribeInbox = (listener: Listener) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

'use client'

import { Avatar, type AvatarProps } from '@/components/ui/avatar'
import { useDirectory } from './workspace-data'

export function useActor(handle: string) {
  return useDirectory().byHandle.get(handle)
}

export function ActorName({ handle, name }: { handle: string; name?: string }) {
  return useActor(handle)?.name ?? name ?? `@${handle}`
}

export function ActorAvatar(props: Omit<AvatarProps, 'name'>) {
  return <Avatar {...props} name={useActor(props.handle)?.name ?? props.handle} />
}

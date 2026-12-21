export const snippet = (text: string) =>
  text
    .replaceAll(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replaceAll(/(?:^|\s)(?:#+\s+|[-*>]\s+)/gu, ' ')
    .replaceAll(/[*`]/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()

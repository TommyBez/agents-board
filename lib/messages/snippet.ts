export const snippet = (text: string) =>
  text
    .replaceAll(/\[(?<label>[^\]]+)\]\([^)]+\)/gu, '$<label>')
    .replaceAll(/(?:^|\s)(?:#+\s+|[-*>]\s+)/gu, ' ')
    .replaceAll(/[*`]/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()

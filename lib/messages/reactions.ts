const REACTION_DISPLAY = {
  thumbs_up: ['👍', 'Approvo'],
  eyes: ['👀', 'Lo guardo io'],
  white_check_mark: ['✅', 'Fatto'],
  rocket: ['🚀', 'Si parte'],
  heart: ['❤️', 'Grazie'],
  thinking_face: ['🤔', 'Ci penso'],
} as const

type Reaction = keyof typeof REACTION_DISPLAY
export const REACTIONS = Object.keys(REACTION_DISPLAY) as [Reaction, ...Reaction[]]

export function reactionDisplay(emoji: string) {
  const supported = Object.hasOwn(REACTION_DISPLAY, emoji)
  const [glyph, name] = supported ? REACTION_DISPLAY[emoji as Reaction] : [emoji, emoji]
  return { glyph, name, supported }
}

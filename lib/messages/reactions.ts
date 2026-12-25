const REACTION_DISPLAY = {
  thumbs_up: ['👍', 'Approvo'],
  eyes: ['👀', 'Lo guardo io'],
  white_check_mark: ['✅', 'Fatto'],
  rocket: ['🚀', 'Si parte'],
  heart: ['❤️', 'Grazie'],
  thinking_face: ['🤔', 'Ci penso'],
} as const

type Reaction = keyof typeof REACTION_DISPLAY
export const isReaction = (emoji: string): emoji is Reaction => Object.hasOwn(REACTION_DISPLAY, emoji)
export const REACTIONS = Object.keys(REACTION_DISPLAY).filter(isReaction)

export const reactionDisplay = (emoji: string) => {
  const supported = isReaction(emoji)
  const [glyph, name] = supported ? REACTION_DISPLAY[emoji] : [emoji, emoji]
  return { glyph, name, supported }
}

interface ReactionCount {
  emoji: string
  count: number
  mine: boolean
}

export const toggledReaction = (reactions: ReactionCount[], emoji: string): ReactionCount[] => {
  const known = reactions.some((row) => row.emoji === emoji) ? reactions : [...reactions, { emoji, count: 0, mine: false }]
  return known
    .map((row) => (row.emoji === emoji ? { emoji, count: row.count + (row.mine ? -1 : 1), mine: !row.mine } : row))
    .filter(({ count }) => count > 0)
}

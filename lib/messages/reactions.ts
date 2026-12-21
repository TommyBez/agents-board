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

export const reactionDisplay = (emoji: string) => {
  const supported = Object.hasOwn(REACTION_DISPLAY, emoji)
  const [glyph, name] = supported ? REACTION_DISPLAY[emoji as Reaction] : [emoji, emoji]
  return { glyph, name, supported }
}

interface ReactionCount {
  emoji: string
  count: number
  mine: boolean
}

export const toggledReaction = (reactions: ReactionCount[], emoji: string): ReactionCount[] => {
  const current = reactions.find((row) => row.emoji === emoji)
  if (!current) {
    return [...reactions, { emoji, count: 1, mine: true }]
  }
  const count = current.count + (current.mine ? -1 : 1)
  const toggled = count > 0 ? [{ emoji, count, mine: !current.mine }] : []
  return reactions.flatMap((row) => (row === current ? toggled : [row]))
}

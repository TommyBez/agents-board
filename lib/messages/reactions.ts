export const REACTION_DISPLAY = {
  thumbs_up: ['👍', 'Approvo'],
  eyes: ['👀', 'Lo guardo io'],
  white_check_mark: ['✅', 'Fatto'],
  rocket: ['🚀', 'Si parte'],
  heart: ['❤️', 'Grazie'],
  thinking_face: ['🤔', 'Ci penso'],
} as const

type Reaction = keyof typeof REACTION_DISPLAY
export const REACTIONS = Object.keys(REACTION_DISPLAY) as [Reaction, ...Reaction[]]

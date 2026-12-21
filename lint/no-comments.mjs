const noComments = {
  meta: { type: 'problem', messages: { comment: 'Comments are not allowed: say it with a name, a type or a test.' }, schema: [] },
  create: (context) => ({
    Program: () => {
      for (const comment of context.sourceCode.getAllComments()) {
        context.report({ loc: comment.loc, messageId: 'comment' })
      }
    },
  }),
}

export default { meta: { name: 't-board' }, rules: { 'no-comments': noComments } }

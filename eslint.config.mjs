import { parser } from 'typescript-eslint'

const noComments = {
  meta: { type: 'problem', messages: { comment: 'Comments are not allowed: say it with a name, a type or a test.' }, schema: [] },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) context.report({ loc: comment.loc, messageId: 'comment' })
      },
    }
  },
}

export default [
  { ignores: ['node_modules/', '.next/', 'out/', 'build/', '.vercel/', '.board/', '.eve/', '.output/', 'next-env.d.ts'] },
  {
    files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
    plugins: { 't-board': { rules: { 'no-comments': noComments } } },
    rules: { 't-board/no-comments': 'error' },
  },
]

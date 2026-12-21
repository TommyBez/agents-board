const NAME = String.raw`(?:"[^"]+"|[a-z_]\w*)`
const TABLE = String.raw`(?:only\s+)?${NAME}(?:\.${NAME})?`
const ALIAS = String.raw`(?:\s+(?:as\s+)?(?!set\b)${NAME})?`
const STATEMENTS = [
  String.raw`insert\s+into\s+${TABLE}${ALIAS}\s*(?:\(|\b(?:default|overriding|select|values|with)\b)`,
  String.raw`update\s+${TABLE}${ALIAS}\s+set\s+(?:\(|${NAME}\s*=)`,
  String.raw`delete\s+from\s+${TABLE}\s*(?:$|[;)])`,
  String.raw`truncate\s+table\s+${TABLE}`,
  String.raw`delete\s+from\s+${TABLE}${ALIAS}\s+(?:returning|using|where)\b`,
]
const SQL_WRITE = new RegExp(String.raw`(?:^|[;()])\s*(?:${STATEMENTS.join('|')})`, 'iu')

const noTestSqlFixtures = {
  meta: {
    type: 'problem',
    messages: { write: 'Tests do not write SQL: use a function of the product or a helper with a domain name in lib/testing/.' },
    schema: [],
  },
  create: (context) => {
    const check = (node, text) => {
      if (SQL_WRITE.test(text)) {
        context.report({ node, messageId: 'write' })
      }
    }
    return {
      Literal: (node) => {
        if (typeof node.value === 'string') {
          check(node, node.value)
        }
      },
      TemplateLiteral: (node) => {
        check(node, node.quasis.map(({ value }) => value.raw).join('expression'))
      },
    }
  },
}

export default noTestSqlFixtures

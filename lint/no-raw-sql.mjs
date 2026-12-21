const HANDLES = new Set(['$client', 'client', 'connection', 'database', 'db', 'pool', 'reader', 'tx', 'writer'])

const memberName = (node) => {
  if (node.type !== 'MemberExpression') {
    return null
  }
  return node.computed ? node.property.value : node.property.name
}

const unwrapped = (node) => {
  if (node.type === 'AwaitExpression') {
    return unwrapped(node.argument)
  }
  if (node.type === 'CallExpression') {
    return unwrapped(memberName(node.callee) === 'connect' ? node.callee.object : node.callee)
  }
  return ['ChainExpression', 'TSAsExpression', 'TSNonNullExpression'].includes(node.type) ? unwrapped(node.expression) : node
}

const isHandle = (node) => {
  const receiver = unwrapped(node)
  return HANDLES.has(receiver.name ?? memberName(receiver))
}

const isSqlTag = (node, sqlNames) => sqlNames.has(node.name ?? memberName(node))

const isTypedQuery = (node, sqlNames) => node?.type === 'TaggedTemplateExpression' && isSqlTag(node.tag, sqlNames)

const noRawSql = {
  meta: {
    type: 'problem',
    messages: {
      query: 'Raw SQL text escapes tsc: build this query with Drizzle and the tables of lib/db/schema.ts.',
      raw: 'sql.raw() puts text into a query with no types or parameters: interpolate columns and values in the sql tag, or use sql.identifier().',
    },
    schema: [],
  },
  create: (context) => {
    const sqlNames = new Set(['sql'])
    return {
      ImportSpecifier: (node) => {
        if (node.parent.source.value.startsWith('drizzle-orm') && node.imported.name === 'sql') {
          sqlNames.add(node.local.name)
        }
      },
      MemberExpression: (node) => {
        if (memberName(node) === 'raw' && isSqlTag(node.object, sqlNames)) {
          context.report({ node, messageId: 'raw' })
        }
      },
      CallExpression: (node) => {
        const method = memberName(node.callee)
        const runsText = method === 'query' || (method === 'execute' && !isTypedQuery(node.arguments[0], sqlNames))
        if (runsText && isHandle(node.callee.object)) {
          context.report({ node, messageId: 'query' })
        }
      },
    }
  },
}

export default noRawSql

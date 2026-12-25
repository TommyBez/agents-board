import { memberName } from './member-name.mjs'

const HANDLES = new Set(['database', 'db', 'tx'])
const SCHEMA_MODULE = /(?:^|\/)(?:db\/)?schema(?:\.[jt]s)?$/u

const rootOf = (node) => {
  if (node.type === 'MemberExpression') {
    return rootOf(node.object)
  }
  return node.type === 'CallExpression' ? rootOf(node.callee) : node
}

const definitionOf = (scope, name) => scope && (scope.set.get(name)?.defs[0] ?? definitionOf(scope.upper, name))

const isTransactionParameter = (definition) =>
  definition?.type === 'Parameter' &&
  definition.node.params[0] === definition.name &&
  definition.node.parent.type === 'CallExpression' &&
  memberName(definition.node.parent.callee) === 'transaction'

const isTable = (definition) => definition?.type === 'ImportBinding' && SCHEMA_MODULE.test(definition.parent.source.value)

const chainMethods = (call) => {
  const member = call.parent
  if (member.type !== 'MemberExpression' || member.object !== call) {
    return []
  }
  const next = member.parent
  return next.type === 'CallExpression' && next.callee === member ? [memberName(member), ...chainMethods(next)] : []
}

const drizzleEnforceWhere = {
  meta: {
    type: 'problem',
    messages: { missing: 'This {{operation}} changes every row of the table: add .where(...) to the chain.' },
    schema: [],
  },
  create: (context) => {
    const definition = (node) => {
      const root = rootOf(node)
      return root.type === 'Identifier' ? definitionOf(context.sourceCode.getScope(node), root.name) : undefined
    }
    const isHandle = (node) => {
      const own = memberName(node) ?? rootOf(node).name
      return HANDLES.has(own) || HANDLES.has(rootOf(node).name) || isTransactionParameter(definition(node))
    }
    return {
      CallExpression: (node) => {
        const operation = memberName(node.callee)
        if (operation !== 'update' && operation !== 'delete') {
          return
        }
        const [table] = node.arguments
        const chain = chainMethods(node)
        const writes = operation === 'update' ? chain[0] === 'set' : table && (isHandle(node.callee.object) || isTable(definition(table)))
        if (writes && !chain.includes('where')) {
          context.report({ node, messageId: 'missing', data: { operation } })
        }
      },
    }
  },
}

export default drizzleEnforceWhere

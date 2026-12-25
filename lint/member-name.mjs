export const memberName = (node) => {
  if (node?.type !== 'MemberExpression') {
    return null
  }
  return node.computed ? node.property.value : node.property.name
}

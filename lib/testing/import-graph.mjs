import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

import ts from 'typescript'

const LOCAL_SPECIFIER = /^(?:\.|@\/)/u

export const root = path.resolve(import.meta.dirname, '../..')

export const fromRoot = (file) => path.relative(root, file)

export const sources = (dir) =>
  readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' ? [] : sources(entryPath)
    }
    return /\.tsx?$/u.test(entry.name) ? [path.join(root, entryPath)] : []
  })

const resolveLocal = (from, specifier) => {
  const base = specifier.startsWith('@/') ? path.join(root, specifier.slice(2)) : path.resolve(path.dirname(from), specifier)
  const candidates = [base, `${base}.ts`, `${base}.tsx`, base.replace(/\.js$/u, '.ts'), path.join(base, 'index.ts')]
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile())
}

const isTypeOnly = (statement) => {
  if (ts.isExportDeclaration(statement)) {
    return statement.isTypeOnly
  }
  const { importClause: clause } = statement
  if (!clause) {
    return false
  }
  if (clause.isTypeOnly) {
    return true
  }
  const names = !clause.name && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : []
  return names.length > 0 && names.every((name) => name.isTypeOnly)
}

const importSpecifiers = (node) => {
  if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
    return [{ specifier: node.moduleSpecifier.text, typeOnly: isTypeOnly(node) }]
  }
  const own =
    ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(node.arguments[0])
      ? [{ specifier: node.arguments[0].text, typeOnly: false }]
      : []
  const nested = []
  ts.forEachChild(node, (child) => {
    nested.push(...importSpecifiers(child))
  })
  return [...own, ...nested]
}

const modules = new Map()

export const readModule = (file) => {
  const known = modules.get(file)
  if (known) {
    return known
  }
  const text = readFileSync(file, 'utf-8')
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const directives = []
  for (const statement of ast.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) {
      break
    }
    directives.push(statement.expression.text)
  }
  const imports = importSpecifiers(ast).map(({ specifier, typeOnly }) => {
    const local = LOCAL_SPECIFIER.test(specifier)
    return { specifier, typeOnly, local, target: local ? resolveLocal(file, specifier) : undefined }
  })
  const parsed = { file, text, ast, directives, imports }
  modules.set(file, parsed)
  return parsed
}

export const reachableFrom = (entries, follows = () => true) => {
  const seen = new Set()
  const queue = [...entries]
  while (queue.length) {
    const file = queue.pop()
    if (!seen.has(file)) {
      seen.add(file)
      const targets = readModule(file).imports.filter((imported) => imported.target && follows(imported))
      queue.push(...targets.map(({ target }) => target))
    }
  }
  return seen
}

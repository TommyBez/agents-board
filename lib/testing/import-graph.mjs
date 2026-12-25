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

const importSpecifiers = (node) => {
  if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
    const { isTypeOnly = false } = ts.isExportDeclaration(node) ? node : (node.importClause ?? {})
    return [{ node, specifier: node.moduleSpecifier.text, typeOnly: isTypeOnly }]
  }
  const own =
    ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(node.arguments[0])
      ? [{ node, specifier: node.arguments[0].text, typeOnly: false }]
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
  const imports = importSpecifiers(ast).map((found) => {
    const local = LOCAL_SPECIFIER.test(found.specifier)
    return { ...found, local, target: local ? resolveLocal(file, found.specifier) : undefined }
  })
  const parsed = { file, text, ast, directives, imports }
  modules.set(file, parsed)
  return parsed
}

export const reachableFrom = (entries, follows = () => true) => {
  const reached = new Set(entries)
  for (const file of reached) {
    for (const imported of readModule(file).imports) {
      if (imported.target && follows(imported)) {
        reached.add(imported.target)
      }
    }
  }
  return reached
}

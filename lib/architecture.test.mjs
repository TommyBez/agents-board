import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import ts from 'typescript'

import { fromRoot, reachableFrom, readModule, root, sources } from './testing/import-graph.mjs'

const SERVER_PACKAGE =
  /^(?!.+\/(?:client|react)(?:\/|$))(?:node:.+|next\/(?:cache|headers|server)|pg|drizzle-orm|better-auth|resend|@(?:vercel|better-auth)\/[^/]+)(?:\/.*)?$/u
const CONSTANT = /^(?:true|'[^']*')$/u
const ACTION_WRAPPERS = new Set(['attemptAction', 'memberAction', 'runAction'])

const screens = [...sources('app'), ...sources('components')]
const library = sources('lib')

const isClientModule = (file) => readModule(file).directives.includes('use client')
const isActionModule = (file) => readModule(file).directives.includes('use server')

test('server modules in lib/ import server-only', () => {
  const agent = reachableFrom(sources('agent'))
  const client = reachableFrom(
    [...screens, ...library].filter(isClientModule),
    ({ target, typeOnly }) => !typeOnly && !isActionModule(target)
  )
  const outsideNext = ['next.config.ts', 'drizzle.config.ts', 'lib/db/schema.ts'].map((file) => path.join(root, file))
  const standalone = reachableFrom([...sources('emails'), ...outsideNext])
  const unmarked = library.filter((file) => {
    const { imports, text } = readModule(file)
    const importsServerPackage = imports.some(({ specifier, typeOnly }) => !typeOnly && SERVER_PACKAGE.test(specifier))
    const isServerModule = importsServerPackage ? true : !client.has(file) && text.includes('process.env')
    const isMarked = imports.some(({ specifier }) => specifier === 'server-only')
    return isServerModule && !isMarked && !agent.has(file) && !standalone.has(file) && !isActionModule(file)
  })
  assert.deepEqual(unmarked.map(fromRoot), [])
})

const isExported = ({ modifiers = [] }) => modifiers.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)

const declaredFunctions = ({ ast }) =>
  ast.statements.filter(ts.isVariableStatement).flatMap((statement) =>
    statement.declarationList.declarations.map(({ name, initializer }) => ({
      name: name.getText(),
      body: initializer && ts.isArrowFunction(initializer) ? initializer.body : undefined,
      exported: isExported(statement),
    }))
  )

const importedFrom = ({ imports }, name) => {
  const isNamed = (element) => !element.propertyName && element.name.text === name
  const imported = imports.find(({ node }) => node.importClause?.namedBindings?.elements?.some(isNamed))
  return imported?.target && fromRoot(imported.target)
}

const isConstantResult = (expression) =>
  ts.isObjectLiteralExpression(expression) &&
  expression.properties.every((property) => ts.isPropertyAssignment(property) && CONSTANT.test(property.initializer.getText()))

const catchesErrors = (module, functions) => {
  const guardedCall = ({ expression }) => {
    const name = expression.getText()
    if (ACTION_WRAPPERS.has(name)) {
      return importedFrom(module, name) === 'lib/run-action.ts'
    }
    const local = functions.find((candidate) => candidate.name === name)
    return Boolean(local?.body) && guardedBody(local.body)
  }
  const guarded = (expression) =>
    ts.isAwaitExpression(expression) ? guarded(expression.expression) : ts.isCallExpression(expression) && guardedCall(expression)
  const returnsResult = (statement) =>
    statement !== undefined &&
    ts.isReturnStatement(statement) &&
    statement.expression !== undefined &&
    [guarded, isConstantResult].some((accepts) => accepts(statement.expression))
  const runsGuarded = (statement) => ts.isExpressionStatement(statement) && guarded(statement.expression)
  const guardedBody = (body) =>
    ts.isBlock(body) ? body.statements.slice(0, -1).every(runsGuarded) && returnsResult(body.statements.at(-1)) : guarded(body)
  return guardedBody
}

const unanalyzedExports = ({ ast }) =>
  ast.statements.filter(
    (statement) =>
      ts.isExportAssignment(statement) ||
      (ts.isExportDeclaration(statement) && !statement.isTypeOnly) ||
      (ts.isFunctionDeclaration(statement) && isExported(statement))
  )

test('every exported server action delegates to runAction or attemptAction', () => {
  const modules = [...screens, ...library].filter(isActionModule).map(readModule)
  assert.ok(modules.length > 0)
  const problems = modules.flatMap((module) => {
    const functions = declaredFunctions(module)
    const guardedBody = catchesErrors(module, functions)
    const unguarded = functions.filter(({ exported, body }) => exported && !(body && guardedBody(body))).map(({ name }) => name)
    return [...unguarded, ...unanalyzedExports(module).map((statement) => statement.getText())].map(
      (name) => `${fromRoot(module.file)}: ${name}`
    )
  })
  assert.deepEqual(problems, [])
})

test('server actions live in modules that start with the directive', () => {
  const inline = [...screens, ...library].filter((file) => !isActionModule(file) && readModule(file).text.includes("'use server'"))
  assert.deepEqual(inline.map(fromRoot), [])
})

test('no script passes --webpack', () => {
  assert.doesNotMatch(readFileSync(path.join(root, 'package.json'), 'utf-8'), /--webpack/u)
})

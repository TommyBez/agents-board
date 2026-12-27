import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import ts from 'typescript'

import { fromRoot, reachableFrom, readModule, root, sources } from './testing/import-graph.mjs'

const SERVER_PACKAGE =
  /^(?!.+\/(?:client|react)(?:\/|$))(?:node:.+|next\/(?:cache|headers|server)|pg|drizzle-orm|better-auth|resend|@(?:vercel|better-auth)\/[^/]+)(?:\/.*)?$/u
const SERVER_ACTIONS = 'use server'
const CONSTANT = /^(?:true|'[^']*')$/u
const ACTION_WRAPPERS = new Set(['attemptAction', 'runAction', 'runInSpace'])

const screens = [...sources('app'), ...sources('components')]
const library = sources('lib')

const isClientModule = (file) => readModule(file).directives.includes('use client')
const isActionModule = (file) => readModule(file).directives.includes(SERVER_ACTIONS)

const importsServerPackage = ({ imports }) => imports.some(({ specifier, typeOnly }) => !typeOnly && SERVER_PACKAGE.test(specifier))
const readsEnvironment = ({ text }) => text.includes('process.env')

const isMarked = ({ imports }) => imports.some(({ specifier }) => specifier === 'server-only')

test('server modules in lib/ import server-only', () => {
  const agent = reachableFrom(sources('agent'))
  const client = reachableFrom(
    [...screens, ...library].filter(isClientModule),
    ({ target, typeOnly }) => !typeOnly && !isActionModule(target)
  )
  const outsideNext = ['next.config.ts', 'drizzle.config.ts', 'lib/db/schema.ts'].map((file) => path.join(root, file))
  const standalone = reachableFrom([...sources('emails'), ...outsideNext])
  const unmarked = library.filter((file) => {
    const parsed = readModule(file)
    const signs = client.has(file) ? [importsServerPackage] : [importsServerPackage, readsEnvironment]
    return signs.some((sign) => sign(parsed)) && !agent.has(file) && !standalone.has(file) && !isActionModule(file) && !isMarked(parsed)
  })
  assert.deepEqual(unmarked.map(fromRoot), [])
})

const isExported = ({ modifiers = [] }) => modifiers.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)

const declaredFunctions = ({ ast }) =>
  ast.statements.flatMap((statement) => {
    if (ts.isFunctionDeclaration(statement)) {
      return [{ name: statement.name?.text ?? 'default', body: statement.body, exported: isExported(statement) }]
    }
    if (!ts.isVariableStatement(statement)) {
      return []
    }
    return statement.declarationList.declarations.map(({ name, initializer }) => ({
      name: name.getText(),
      body: initializer && ts.isArrowFunction(initializer) ? initializer.body : undefined,
      exported: isExported(statement),
    }))
  })

const importedFrom = ({ ast, imports }, name) => {
  const declaration = ast.statements.find(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      statement.importClause?.namedBindings &&
      ts.isNamedImports(statement.importClause.namedBindings) &&
      statement.importClause.namedBindings.elements.some((element) => !element.propertyName && element.name.text === name)
  )
  const imported = declaration && imports.find(({ specifier }) => specifier === declaration.moduleSpecifier.text)
  return imported?.target && fromRoot(imported.target)
}

const isConstantResult = (expression) =>
  ts.isObjectLiteralExpression(expression) &&
  expression.properties.every((property) => ts.isPropertyAssignment(property) && CONSTANT.test(property.initializer.getText()))

const catchesErrors = (module, functions) => {
  const guardedCall = ({ expression, arguments: args }) => {
    const name = expression.getText()
    if (ACTION_WRAPPERS.has(name)) {
      return importedFrom(module, name) === 'lib/run-action.ts'
    }
    if (name === 'keepValues') {
      return importedFrom(module, name) === 'lib/action-result.ts' && guarded(args[1])
    }
    const local = functions.find((candidate) => candidate.name === name)
    return Boolean(local?.body) && guardedBody(local.body)
  }
  const guarded = (expression) => {
    if (ts.isAwaitExpression(expression)) {
      return guarded(expression.expression)
    }
    return ts.isCallExpression(expression) && guardedCall(expression)
  }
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
  ast.statements.filter((statement) => ts.isExportAssignment(statement) || (ts.isExportDeclaration(statement) && !statement.isTypeOnly))

test('every exported server action delegates to runAction, runInSpace or attemptAction', () => {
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
  const inline = [...screens, ...library].filter((file) => !isActionModule(file) && readModule(file).text.includes(`'${SERVER_ACTIONS}'`))
  assert.deepEqual(inline.map(fromRoot), [])
})

test('only the modules that first look for a formal decision unblock a task on Board', () => {
  const callers = [...screens, ...library, ...sources('agent')].filter((file) => readModule(file).text.includes('tasks.unblock('))
  assert.deepEqual(callers.map(fromRoot).toSorted(), [
    'agent/lib/work.ts',
    'lib/tasks/commands.ts',
    'lib/tasks/decision-answer.ts',
    'lib/tasks/decisions.ts',
  ])
})

test('the interface never says incarico', () => {
  const saying = [...screens, ...library, ...sources('emails')].filter((file) => /incaric/iu.test(readModule(file).text))
  assert.deepEqual(saying.map(fromRoot), [])
})

test('no script passes --webpack', () => {
  const { scripts } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf-8'))
  assert.deepEqual(
    Object.entries(scripts).filter(([, command]) => command.includes('--webpack')),
    []
  )
})

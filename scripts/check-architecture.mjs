import fs from 'node:fs'
import path from 'node:path'
import { builtinModules } from 'node:module'
import ts from 'typescript'

const layers = { src: ['src', 'shared'], shared: ['shared'], server: ['server', 'shared'] }
const files = Object.keys(layers).flatMap((dir) => ts.sys.readDirectory(dir, ['.ts', '.tsx'], [], ['**/*']))
const canonical = (file) => path.resolve(file).replaceAll('\\', '/')
const modules = new Map(files.map((f) => [canonical(f), new Set()]))
const label = (file) => path.relative('.', file).replaceAll('\\', '/')
const errors = new Set()
function check(file, ref) {
  const layer = label(file).split('/')[0]
  if (!ref.startsWith('.')) {
    if (layer !== 'server' && (ref.startsWith('node:') || builtinModules.includes(ref)))
      errors.add(label(file) + ' imports ' + ref)
    if (layer === 'shared' && /^(?:react|react-dom)(?:$|\/)/.test(ref))
      errors.add(label(file) + ' imports ' + ref)
    return
  }
  if (/\.(css|svg|png)$/.test(ref)) return
  const base = canonical(path.resolve(path.dirname(file), ref)).replace(/\.js$/, '')
  const resolved = [base, base + '.ts', base + '.tsx', base + '/index.ts', base + '/index.tsx'].find((f) =>
    modules.has(f),
  )
  if (!resolved || !layers[layer].includes(label(resolved).split('/')[0])) {
    errors.add(label(file) + ' cannot depend on ' + ref)
    return
  }
  modules.get(file).add(resolved)
}
for (const file of modules.keys()) {
  const parsed = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) check(file, node.moduleSpecifier.text)
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      check(file, node.arguments[0].text)
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      check(file, node.argument.literal.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(parsed)
}
const seen = new Set(),
  stack = []
function traverse(file) {
  if (stack.includes(file)) {
    errors.add('Cycle: ' + [...stack.slice(stack.indexOf(file)), file].map(label).join(' -> '))
    return
  }
  if (seen.has(file)) return
  seen.add(file)
  stack.push(file)
  for (const target of modules.get(file)) traverse(target)
  stack.pop()
}
for (const file of modules.keys()) traverse(file)
if (errors.size) throw Error([...errors].join('\n'))
console.log('Verified module boundaries and acyclic dependencies in ' + modules.size + ' files.')

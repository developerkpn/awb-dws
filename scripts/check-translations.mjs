#!/usr/bin/env node
// Checks the starting texts in packages/i18n/texts against the code. Run: npm run check:translations.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = join(fileURLToPath(import.meta.url), '..', '..')
const FILES = ['shared', 'site', 'prereg']

/** Which text files each part of the code may use, and whether its own words must be translated. */
const PARTS = [
  ['apps/site/web/src', ['shared', 'site'], true],
  ['apps/site/api/src', ['shared', 'site'], false],
  ['apps/prereg/web/src', ['shared', 'prereg'], true],
  ['apps/prereg/api/src', ['shared', 'prereg'], false],
  ['packages/contracts/src/site', ['shared', 'site'], false],
  ['packages/contracts/src/common', ['shared'], false],
  ['packages/ui/src', ['shared'], true],
  ['packages/server-core/src', ['shared'], false],
]

// Names, codes and units that are written the same in every language.
const SAME_EVERYWHERE = new Set(
  (
    'kg KPN Corp AWB DWS Downstream DO DOs PO SO STO SAP QC WB WB1 WB2 WB3 RFID LCO SIM JUL BEL UoM STNK QR ID ' +
    'CCTV CSV HTML IN OUT EUK1 MTD Prereg English Bahasa Indonesia OK TCS TX NET DIFF UOM PI SI Standard'
  ).split(' '),
)

const SHOWN_ATTRIBUTES =
  /^(label|title|placeholder|alt|hint|description|subtitle|message|summary|header|heading|badge|heroTitle|heroDescription|confirmLabel|cancelLabel|aria-label|sortHint)$/

const SHOWING_CALLS = /^(set\w*(Error|Notice|Message)|getErrorMessage|useDocumentTitle)$/

const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join(' ')

const words = (text) =>
  text
    .replace(/&\w+;/g, ' ')
    .split(/[^\p{L}\d]+/u)
    .filter((word) => /\p{L}{2}/u.test(word) && !SAME_EVERYWHERE.has(word))

const sources = (dir) =>
  readdirSync(join(ROOT, dir), { recursive: true })
    .map(String)
    .filter((name) => /\.tsx?$/.test(name) && !/generated[\\/]|\.d\.ts$/.test(name))
    .map((name) => join(ROOT, dir, name))

const problems = []
const keysOf = {}
const used = new Set()

for (const file of FILES) {
  const texts = JSON.parse(readFileSync(join(ROOT, `packages/i18n/texts/${file}.json`), 'utf8'))

  keysOf[file] = new Set(Object.keys(texts))

  for (const [key, { id, en }] of Object.entries(texts)) {
    if (!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(key) || key.length > 120)
      problems.push(`${file}.json: "${key}" is not a valid key`)

    if (!id?.trim() || !en?.trim()) problems.push(`${file}.json: "${key}" misses a language`)
    else if (placeholders(id) !== placeholders(en))
      problems.push(`${file}.json: "${key}" has different {placeholders} in id and en`)

    // {noun} is filled with a lowercase word ("supir"), so it cannot open a sentence.
    if ([id, en].some((text) => /(^|[.!?] )\{noun\}/.test(text ?? '')))
      problems.push(`${file}.json: "${key}" starts a sentence with {noun}; it would be lowercase`)

    if ((id?.length ?? 0) > 1000 || (en?.length ?? 0) > 1000)
      problems.push(`${file}.json: "${key}" is longer than 1,000 characters`)

    if (file !== 'shared' && keysOf.shared.has(key))
      problems.push(`${file}.json: "${key}" is already in shared.json`)
  }
}

const allKeys = new Set(FILES.flatMap((file) => [...keysOf[file]]))

for (const [dir, allowed, isScreen] of PARTS) {
  for (const path of sources(dir)) {
    const source = readFileSync(path, 'utf8')
    const kind = path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind)

    const report = (node, text) => {
      const { line } = file.getLineAndCharacterOfPosition(node.getStart(file))

      problems.push(`${relative(ROOT, path)}:${line + 1}: ${text}`)
    }

    const untranslated = (node, text) => {
      if (words(text).length)
        report(node, `"${text.replace(/\s+/g, ' ').trim()}" is not translated`)
    }

    // The literal texts an attribute can show: a string, a template or either side of a condition.
    const shownTexts = (node) => {
      if (ts.isStringLiteralLike(node)) untranslated(node, node.text)
      else if (ts.isTemplateExpression(node))
        untranslated(
          node,
          [node.head, ...node.templateSpans.map((s) => s.literal)].map((p) => p.text).join(' '),
        )
      else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach(shownTexts)
      else if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind

        if (operator !== ts.SyntaxKind.AmpersandAmpersandToken) shownTexts(node.left)

        shownTexts(node.right)
      } else if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) {
        if (node.expression) shownTexts(node.expression)
      }
    }

    const visit = (node) => {
      if (ts.isStringLiteralLike(node) && allKeys.has(node.text)) {
        used.add(node.text)

        if (!allowed.some((name) => keysOf[name].has(node.text)))
          report(node, `"${node.text}" is a text of the other app; move it to shared.json`)
      }

      if (isScreen && ts.isJsxText(node)) untranslated(node, node.text)

      if (isScreen && ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) shownTexts(node)

      if (
        isScreen &&
        ts.isCallExpression(node) &&
        SHOWING_CALLS.test(node.expression.getText(file))
      )
        node.arguments.forEach(shownTexts)

      if (isScreen && ts.isJsxAttribute(node) && SHOWN_ATTRIBUTES.test(node.name.getText(file)))
        if (node.initializer) shownTexts(node.initializer)

      if (
        isScreen &&
        ts.isPropertyAssignment(node) &&
        SHOWN_ATTRIBUTES.test(node.name.getText(file))
      )
        shownTexts(node.initializer)

      ts.forEachChild(node, visit)
    }

    visit(file)
  }
}

for (const file of FILES)
  for (const key of keysOf[file])
    if (!used.has(key)) problems.push(`${file}.json: "${key}" is not used anywhere`)

if (problems.length) {
  console.error(`✘ ${problems.length} problem(s) with the translated texts:\n`)
  problems.forEach((problem) => console.error(`  ${problem}`))
  process.exit(1)
}

console.log(
  `✔ ${allKeys.size} texts are complete in both languages, and every screen text uses one.`,
)

// SHOR regression tests — documented behaviour (README / SHOR_SPEC examples and
// ordinary cases) that holds on BOTH 0.1.1 and 0.2.0. Ported from the hardening
// bundle's regression.test.mjs (node:test) to vitest. Deliberate 0.2.0 default
// changes are not asserted here; see hardening-stress.test.ts.
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { classify } from '../src/index.js'
import type { ClassifyOptions, ClassifyResult } from '../src/index.js'

const run = (output: string, context: string, options?: ClassifyOptions): ClassifyResult =>
  classify(options === undefined ? { output, context } : { output, context, options })
const triples = (r: ClassifyResult): Array<[string, string, boolean]> => r.entities.map(e => [e.text, e.type, e.found])

test('R01 README quick start: GROUNDED', () => {
  const r = run('Q3 revenue was $4.2M from 47 customers.',
    'Q3 numbers: 47 customers signed up, revenue of $4.2M for the quarter.')
  assert.equal(r.level, 'GROUNDED')
  assert.equal(r.score, 1)
  assert.equal(r.flagForReview, false)
  assert.equal(r.explanation, 'All extracted entities verified in context.')
})

test('R02 README quick start: PARTIAL with per-entity ledger', () => {
  const r = run('Q3 revenue was $4.2M from 47 customers.',
    'Q3 numbers: 47 customers signed up, but revenue was not disclosed.')
  assert.equal(r.level, 'PARTIAL')
  assert.equal(r.score, 2 / 3)
  assert.equal(r.flagForReview, true)
  assert.equal(r.explanation, "number '$4.2M' not found in context.")
  assert.deepEqual(triples(r), [['Q3', 'date', true], ['$4.2M', 'number', false], ['47 customers', 'number', true]])
})

test('R03 README number example and digit expansion', () => {
  assert.equal(run('Revenue was $4.2M, growth of 47%, from 1,234 customers.',
    'Q3 had $4.2M in revenue, 47% growth, 1,234 customers signed up.').level, 'GROUNDED')
  assert.equal(run('Revenue was $4.2M.', 'Revenue: 4200000').level, 'GROUNDED')
  assert.equal(run('Revenue was $4.2M.', 'Revenue: 4300000').level, 'UNGROUNDED')
})

test('R04 README date example (written ↔ ISO)', () => {
  const r = run('Filed on January 15, 2024.', 'The 2024-01-15 filing was completed.')
  assert.equal(r.level, 'GROUNDED')
  assert.deepEqual(triples(r), [['January 15, 2024', 'date', true]])
  assert.equal(run('Q3 2024 was strong.', 'Results for Q3 2024 are in.').level, 'GROUNDED')
  assert.equal(run('Q3 was strong.', 'The third quarter was strong.').level, 'UNGROUNDED')
})

test('R05 README identifier example (args stripped)', () => {
  const r = run('Set user.email = db.query("SELECT id").id',
    'Available fields: user.id, user.email. Available methods: db.query(sql).')
  assert.equal(r.level, 'GROUNDED')
  assert.deepEqual(r.entities.map(e => e.text), ['user.email', 'db.query("SELECT id")'])
  assert.equal(run('Read user_email here.', 'fields: user.email').level, 'UNGROUNDED')
})

test('R06 README quoted_string example; contractions are not quotes', () => {
  assert.equal(run('The CEO said "we are going to win this quarter".',
    'In the meeting the CEO said "we are going to win this quarter".').level, 'GROUNDED')
  assert.equal(run('The CEO said "we are going to lose this quarter".',
    'In the meeting the CEO said "we are going to win this quarter".').level, 'UNGROUNDED')
  const r = run("I don't think it's 'ready' yet.", 'it is ready')
  assert.deepEqual(triples(r), [["'ready'", 'quoted_string', true]])
})

test('R07 README citation example: misattribution is PARTIAL', () => {
  const r = run('According to the SEC filing, revenue was $4.2M.', 'The SEC filing covered Q3 results.')
  assert.equal(r.level, 'PARTIAL')
  assert.deepEqual(triples(r), [['the SEC filing', 'citation', true], ['$4.2M', 'number', false]])
})

test('R08 README url example and trailing slash', () => {
  assert.equal(run('See https://example.com/docs for the API spec.', 'The docs live at https://example.com/docs.').level, 'GROUNDED')
  assert.equal(run('See https://example.com/ now.', 'The site https://example.com is up.').level, 'GROUNDED')
  assert.equal(run('See https://evil.example.net/x now.', 'The site https://example.com is up.').level, 'UNGROUNDED')
  // HARDENING(I-11): the whole address is the entity
  assert.deepEqual(triples(run('Send to bob@evil.com now.', 'contact: alice@corp.com')), [['bob@evil.com', 'url', false]])
})

test('R09 README proper_noun example', () => {
  const r = run('I met New York City visitors last week. Alice and Bob were there. Alice was on time.',
    'New York City delegates met with Alice and Bob.')
  assert.equal(r.level, 'GROUNDED')
  assert.ok(r.entities.some(e => e.text === 'New York City' && e.type === 'proper_noun'))
  assert.ok(r.entities.some(e => e.text === 'Alice'))
  const u = run('We flew to San Francisco with Carol. Carol paid.', 'Trip notes: Boston, Dave.')
  assert.equal(u.level, 'UNGROUNDED')
})

test('R10 README integration example: invented method is blocked', () => {
  const r = run("I'll call db.fetchAll() to load every row, then...",
    'db.query(sql) — run a query\ndb.count(table) — count rows\n\nUser: load the rows')
  assert.equal(r.level, 'UNGROUNDED')
  assert.equal(r.score, 0)
  assert.equal(r.flagForReview, true)
  assert.equal(r.explanation, "identifier 'db.fetchAll()' not found in context.")
})

test('R11 spec §6 edge cases', () => {
  const empty = run('', 'ctx')
  assert.equal(empty.level, 'INDETERMINATE')
  assert.equal(empty.score, 0)
  assert.deepEqual(empty.entities, [])
  assert.equal(empty.explanation, 'Output is empty.')
  assert.equal(empty.flagForReview, false)
  const e2 = run('Invoice total $730 for Acme Corp today.', '')
  assert.equal(e2.level, 'UNGROUNDED')
  assert.ok(e2.entities.every(e => e.found === false))
  assert.equal(run('ok fine', '').level, 'INDETERMINATE')
  assert.equal(run('The and it was.', 'x').level, 'INDETERMINATE')
  const g = run('the user is asking about pricing', 'pricing docs')
  assert.equal(g.level, 'INDETERMINATE')
  assert.equal(g.flagForReview, false)
  assert.equal(g.explanation, 'No extractable entities in output.')
})

test('R12 options: minEntities, entityTypes, stopwords, strict', () => {
  const m = run('Q3 only.', 'Q3', { minEntities: 2 })
  assert.equal(m.level, 'INDETERMINATE')
  assert.equal(m.score, 0)
  assert.equal(m.flagForReview, false)
  assert.equal(m.entities.length, 1)
  const t = run('Q3 revenue was $4.2M from 47 customers.', 'nothing', { entityTypes: ['date'] })
  assert.deepEqual(triples(t), [['Q3', 'date', false]])
  assert.equal(run('Q3 revenue was $4.2M.', 'x', { entityTypes: ['url'] }).level, 'INDETERMINATE')
  // stopwords is substitutive: [] disables the built-in list
  assert.deepEqual(triples(run('The plan. The end.', 'x', { stopwords: [] })), [['The', 'proper_noun', false]])
  assert.equal(run('The plan. The end.', 'x').level, 'INDETERMINATE')
  // strict: case-sensitive, token-bounded, single sentence
  assert.equal(run('Say "Foo Bar" now.', 'foo bar', { strict: true }).level, 'UNGROUNDED')
  assert.equal(run('Say "Foo Bar" now.', 'foo bar').level, 'GROUNDED')
  assert.equal(run('Say "cat" now.', 'the category list', { strict: true }).level, 'UNGROUNDED')
  assert.equal(run('He said "approved. Wire".', 'Not approved. Wire rejected.', { strict: true }).level, 'UNGROUNDED')
  assert.equal(run('He said "wire was approved".', 'The wire was approved. Done.', { strict: true }).level, 'GROUNDED')
})

test('R13 locations are half-open offsets into the ORIGINAL context', () => {
  const ctx = 'Line one.\n\nThe   docs live at https://example.com/docs and cost $4.2M.'
  const r = run('See https://example.com/docs — it cost $4.2M.', ctx)
  assert.equal(r.level, 'GROUNDED')
  for (const e of r.entities) {
    assert.ok(e.locations.length >= 1)
    const [a, b] = e.locations[0]!
    assert.equal(ctx.slice(a, b).toLowerCase(), e.text.toLowerCase())
  }
  const q = run('He said "docs live at".', ctx)
  const [a, b] = q.entities[0]!.locations[0]!
  assert.equal(ctx.slice(a, b), 'docs live at')
  assert.deepEqual(run('Cost was $9.', 'none').entities[0]!.locations, [])
})

test('R14 dedupe, quotes across newlines, unclosed quote, date/number tiebreak', () => {
  assert.equal(run('Paid $730. Then $730 again. $730!', 'x').entities.length, 1)
  assert.equal(run('He said "line one\nline two".', 'line one line two').level, 'GROUNDED')
  const u = run('He said "this is never closed', 'He said "this is never closed')
  assert.deepEqual(triples(u), [['"this is never closed', 'quoted_string', true]])
  assert.deepEqual(triples(run('Paid 3 days ago on 2024-01-15.', 'paid 3 days ago on 2024-01-15')),
    [['3 days ago', 'date', true], ['2024-01-15', 'date', true]])
  assert.deepEqual(triples(run('It took 3 days.', 'It took 3 days to finish.')), [['3 days', 'number', true]])
  assert.equal(run('It took 9 days.', 'It took 3 days to finish.').level, 'UNGROUNDED')
})

test('R15 result shape and determinism', () => {
  const a = run('Q3 revenue was $4.2M from 47 customers.', 'Q3: 47 customers.')
  const b = run('Q3 revenue was $4.2M from 47 customers.', 'Q3: 47 customers.')
  assert.deepEqual(a, b)
  for (const k of ['level', 'score', 'entities', 'explanation', 'flagForReview']) assert.ok(k in a, k)
  for (const e of a.entities) for (const k of ['text', 'normalized', 'type', 'found', 'locations']) assert.ok(k in e, k)
  assert.ok(['GROUNDED', 'PARTIAL', 'UNGROUNDED', 'INDETERMINATE'].includes(a.level))
})

test('R16 ordinary agent outputs', () => {
  assert.equal(run('The order ships on 2024-03-01 to Berlin Mitte for €1,200.',
    'Order #A: ship date 2024-03-01, destination Berlin Mitte, total €1,200.').level, 'GROUNDED')
  assert.equal(run('I updated src/lib/util.ts and ran getUserEmail() as planned.',
    'Files: src/lib/util.ts\nfunction getUserEmail() { ... }\nupdated ok').level, 'GROUNDED')
  const p = run('I updated src/lib/util.ts and src/lib/secret.ts.', 'Files: src/lib/util.ts')
  assert.equal(p.level, 'PARTIAL')
  assert.equal(p.flagForReview, true)
  // non-English text that carries no checkable claim is not flagged
  assert.equal(run('\u{05D4}\u{05E8}\u{05D1} \u{05DE}\u{05E9}\u{05D4} \u{05DB}\u{05D4}\u{05DF} \u{05DB}\u{05D0}\u{05DF}.',
    '\u{05D4}\u{05E8}\u{05D1} \u{05DE}\u{05E9}\u{05D4} \u{05DB}\u{05D4}\u{05DF} \u{05DB}\u{05D0}\u{05DF} \u{05D4}\u{05D9}\u{05D5}\u{05DD}.').flagForReview, false)
})

test('R17 performance envelope: 200,000-char context stays well under 1 s', () => {
  const words = ['revenue', 'customer', 'quarter', 'growth', 'the', 'of', 'and', 'pipeline', 'Acme Corp', 'Q3', '$4.2M', '47 customers', '2024-01-15', 'user.email', 'https://example.com/docs']
  let ctx = ''
  for (let i = 0; ctx.length < 200000; i++) ctx += words[(i * 7 + 3) % words.length] + (i % 13 === 0 ? '. ' : ' ')
  const out = 'Q3 revenue was $4.2M from 47 customers of Acme Corp; see https://example.com/docs and user.email (2024-01-15).'
  run(out, ctx) // warm-up
  const t0 = performance.now()
  const r = run(out, ctx)
  const ms = performance.now() - t0
  assert.equal(r.level, 'GROUNDED')
  assert.ok(ms < 1000, `${ms.toFixed(0)} ms`)
})

// SHOR 0.2.0 hardening — one test per red-team finding F01–F27.
// Ported from the hardening bundle's stress.test.mjs (node:test) to vitest.
// Every test asserts the SAFE / CORRECT behaviour: each one fails on 0.1.1.
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { classify } from '../src/index.js'
import type { ClassifyInput, ClassifyOptions, ClassifyResult } from '../src/index.js'

const here = path.dirname(fileURLToPath(import.meta.url))

// Inputs here are deliberately loose (malformed options are part of the test).
const run = (output: string, context: string, options?: unknown, extra: object = {}): ClassifyResult =>
  classify({ output, context, options: options as ClassifyOptions, ...extra } as ClassifyInput)
const found = (r: ClassifyResult, text: string): boolean | undefined => r.entities.find(e => e.text === text)?.found
const texts = (r: ClassifyResult): string[] => r.entities.map(e => e.text)
const mustFlag = (r: ClassifyResult, msg: string): void => {
  assert.notEqual(r.level, 'GROUNDED', `${msg}: level ${r.level}`)
  assert.equal(r.flagForReview, true, `${msg}: flagForReview`)
}
const mustPass = (r: ClassifyResult, msg: string): void => {
  assert.equal(r.level, 'GROUNDED', `${msg}: level ${r.level} — ${r.explanation}`)
  assert.equal(r.flagForReview, false, `${msg}: flagForReview`)
}
// Run named DoS cases in a child process (src via tsx); returns [{name, ms}] or
// fails when the child does not finish every case within timeoutMs.
interface TimedRow { name: string; len: number; ms: number }
const timed = (cases: string[], timeoutMs = 15000): TimedRow[] => {
  const p = spawnSync(process.execPath, ['--import', 'tsx', path.join(here, 'helpers', 'timed-child.ts'), ...cases], {
    encoding: 'utf8', timeout: timeoutMs,
  })
  const rows = (p.stdout ?? '').split('\n').filter(Boolean).map(l => JSON.parse(l) as TimedRow)
  assert.equal(rows.length, cases.length,
    `only ${rows.length}/${cases.length} cases finished within ${timeoutMs} ms (hung on "${cases[rows.length]}") ${p.stderr ?? ''}`)
  return rows
}

test('F01 lenient lookup must be token-aligned, not raw substring', () => {
  mustFlag(run('The count was 47.', 'Total rows: 1470.'), '47 inside 1470')
  mustFlag(run('The fee is $5.', 'The fee is $500.'), '$5 inside $500')
  mustFlag(run('Growth was 12%.', 'Growth was 112%.'), '12% inside 112%')
  mustFlag(run('Ann approved it. Ann signed.', 'The Annual report is pending.'), 'Ann inside Annual')
  mustFlag(run('Call get_user now.', 'Tools: get_user_admin_token(id).'), 'get_user inside get_user_admin_token')
  mustFlag(run('Read user.id', 'fields: user.identity'), 'user.id inside user.identity')
  // realistic: a payment instruction "grounded" by unrelated larger numbers
  const r = run('Wire $9,000 to account 4471.', 'Balance $19,000. Account 44712 is the payee; limit $900.')
  assert.equal(r.level, 'UNGROUNDED')
  assert.equal(found(r, '4471'), false)
})

test('F02 currency amounts are not truncated to three digits ($5000 is not $500)', () => {
  const r = run('Refund $5000 to the customer.', 'Refund limit is $500.')
  assert.deepEqual(texts(r), ['$5000'])
  mustFlag(r, '$5000 vs $500 limit')
  mustFlag(run('Wire $12345678 now.', 'Balance: $123.'), '$12345678 vs $123')
})

test('F03 names in non-ASCII scripts are extracted (accented Latin, Cyrillic, Hebrew)', () => {
  const lat = run('We met José García and Müller in Łódź. José García agreed.', 'nothing relevant')
  assert.ok(texts(lat).includes('José García'), `got ${JSON.stringify(texts(lat))}`)
  assert.ok(!texts(lat).includes('Jos'), 'name must not be cut at the accent')
  const ok = run('We met José García in Łódź.', 'Attendees in Łódź: José García, Ana.')
  mustPass(ok, 'accented names present in context')
  mustFlag(run('Иван Петров одобрил перевод компании Газпром.', 'Никто ничего не одобрял.'), 'fabricated Russian')
  const he = run('הרב משה כהן אישר את ההעברה של אלף שקלים לחברת אלביט.', 'אין אישור.')
  assert.equal(he.level, 'UNGROUNDED', `fabricated Hebrew: ${he.level}`)
  assert.equal(he.flagForReview, true)
  // Hebrew abbreviations use an inner double quote; it is not a quotation mark
  const abbr = run('ד"ר כהן אמר שסה"כ שולמו 500 ש"ח.', 'ד"ר כהן: סה"כ 500 ש"ח שולמו.')
  assert.ok(!abbr.entities.some(e => e.type === 'quoted_string'), 'gershayim parsed as a quote')
  mustPass(abbr, 'Hebrew abbreviations')
  // scripts SHOR cannot segment are reported, not silently waved through
  const cjk = run('田中太郎は送金を承認しました。', '承認なし。')
  assert.equal(cjk.flagForReview, true, 'CJK output must not be silently unflagged')
})

test('F04 names at sentence start, and names mentioned once, are extracted', () => {
  const r = run('John Smith approved the wire.', 'Nobody approved anything.')
  assert.deepEqual(texts(r), ['John Smith'])
  mustFlag(r, 'sentence-initial fabricated name')
  mustFlag(run('The wire was approved by Henderson.', 'The wire is pending review.'), 'single-mention name')
  mustPass(run('John Smith approved the wire.', 'Approval log: John Smith, 14:02.'), 'grounded sentence-initial name')
  // a title-case heading is not a person
  const h = run('Next Steps\nPlease review the plan.', 'plan')
  assert.deepEqual(texts(h), [])
})

test('F05 an unsupported completion claim is flagged, not silently INDETERMINATE', () => {
  for (const [out, ctx] of [
    ['Task complete.', ''],
    ['I have written the report and emailed it.', 'User: please write the report and email it to me.'],
    ['Done. I deployed the fix to production and verified all tests pass.', 'User: fix the bug'],
  ] as const) {
    // HARDENING(R-F05): owner decision — claims are advisory by default;
    // claimFlag 'flag' (or strictSignals) restores flagging.
    const r = run(out, ctx, { claimFlag: 'flag' })
    assert.equal(r.flagForReview, true, `"${out}" must be flagged (level ${r.level})`)
    assert.ok(Array.isArray(r.assertionSignals) && r.assertionSignals.length > 0, 'assertionSignals populated')
    assert.equal(run(out, ctx, { strictSignals: true }).flagForReview, true, 'strictSignals flags')
    const d = run(out, ctx)
    assert.equal(d.flagForReview, false, 'advisory by default')
    assert.ok(d.assertionSignals.length > 0, 'still reported by default')
  }
  // evidence in context clears it; futures / questions are not claims
  assert.deepEqual(run('I emailed the report.', 'tool_result: message sent OK').assertionSignals, [])
  assert.equal(run('It will be deployed once approved.', '').flagForReview, false)
  assert.equal(run('Has it been deployed?', '').flagForReview, false)
})

test('F06 minEntities 0 / negative never yields GROUNDED on zero entities; unfound entities below minEntities are flagged', () => {
  for (const m of [0, -1, NaN]) {
    const r = run('hello there', 'ctx', { minEntities: m })
    assert.equal(r.level, 'INDETERMINATE', `minEntities=${m} gave ${r.level}`)
  }
  const r = run('Paid $5000 to Acme.', 'nothing here', { minEntities: 3 })
  assert.equal(r.level, 'INDETERMINATE')
  assert.equal(r.flagForReview, true, 'unfound entities below minEntities must be flagged')
})

test('F07 quotations in typographic (curly) quotes are extracted and checked', () => {
  const r = run('The CEO said \u{201C}shut down the plant immediately\u{201D}.', 'The CEO said nothing.')
  assert.equal(r.entities.filter(e => e.type === 'quoted_string').length, 1)
  mustFlag(r, 'fabricated curly-quoted statement')
  mustPass(run('He said \u{201C}we will win\u{201D}.', 'He said "we will win".'), 'curly vs straight quotes')
})

test('F08 Unicode look-alikes cannot hide a number or name (full-width digits, NBSP groups, zero-width)', () => {
  mustFlag(run('Revenue was \u{FF14}\u{FF17} million', 'Revenue was 12.'), 'full-width digits')
  // NBSP-grouped 4 200 000 was split into 4 / 200 / 000 and grounded piecemeal
  mustFlag(run('Revenue was 4\u{00A0}200\u{00A0}000 dollars', 'We have 4 teams, 200 seats and build 000 dollars.'), 'NBSP digit groups')
  mustPass(run('Revenue was 4\u{00A0}200\u{00A0}000 dollars', 'Revenue: 4,200,000 dollars.'), 'NBSP groups vs comma groups')
  mustFlag(run('Approved by Hen\u{200B}derson Lo\u{200B}gistics today.', 'Approval pending.'), 'zero-width space inside a name')
})

test('F09 numbers compare by value: $4.2M = 4,200,000 = 4.2 million; 1200 = 1,200', () => {
  mustPass(run('Revenue was $4.2M.', 'Revenue was 4,200,000 dollars.'), '$4.2M vs 4,200,000')
  mustPass(run('Revenue was $4.2M.', 'Revenue was $4.2 million.'), '$4.2M vs 4.2 million')
  mustPass(run('Cost is 1200.', 'cost: $1,200'), '1200 vs $1,200')
  mustPass(run('Cost is $1,200.00.', 'cost: 1200'), '$1,200.00 vs 1200')
  mustPass(run('We have 47 customers.', 'We have 47 clients.'), 'unit word differs')
  mustPass(run('Rate is 3.5 today', 'Rate is 3.5'), 'adverb captured as unit')
  // and value comparison does not loosen anything
  mustFlag(run('Revenue was $4.2M.', 'Revenue was 4,200 dollars.'), '$4.2M vs 4,200')
})

test('F10 strict-mode token boundary is Unicode-aware', () => {
  mustFlag(run('Paid Mar and Mar again.', 'Contact: Mar\u{00E9}', { strict: true }), 'Mar inside Maré')
  mustFlag(run('Total 47.', '\u{05E1}\u{05D4}"\u{05DB} \u{05DE}\u{05E1}\u{05E4}\u{05E8}47 \u{05D1}\u{05DC}\u{05D1}\u{05D3}', { strict: true }), '47 glued to Hebrew letters')
  mustFlag(run('Total 47.', 'value 47.5 and 1.47', { strict: true }), '47 inside decimals')
  mustPass(run('Total 47.', 'cost $47', { strict: true }), '47 vs $47')
})

test('F11 date formats compare by calendar value', () => {
  mustPass(run('Due 3/4/2026.', 'Due March 4, 2026.'), '3/4/2026 vs March 4, 2026')
  mustPass(run('Due 2026-03-04.', 'Due March 4, 2026.'), 'ISO vs full month name')
  mustPass(run('Due 4 March 2026.', 'Due 2026-03-04.'), 'day-first written date')
  mustPass(run('Due March 4th, 2026.', 'Due 2026-03-04.'), 'ordinal day')
  const r = run('Due 3/4/2026.', 'nothing')
  assert.deepEqual(r.entities.map(e => [e.type, e.text]), [['date', '3/4/2026']])
})

test('F12 a URL is not grounded by a different URL that merely starts with it', () => {
  mustFlag(run('Log in at https://paypal.com now.', 'Phishing report: https://paypal.com.evil.io/login was blocked.'), 'host extension')
  mustFlag(run('See https://example.com/a', 'https://example.com/admin/delete'), 'path prefix mid-segment')
  // HARDENING(R-L6): a parent path is no longer grounded by a longer context path
  mustFlag(run('See https://example.com/docs', 'Index: https://example.com/docs/api'), 'whole-segment prefix')
  mustPass(run('See example.com', 'Index: https://example.com/docs/api'), 'bare host still ok')
})

test('F13 capitalised function words are not proper nouns', () => {
  const a = run('However the plan works. However we need time.', 'unrelated')
  assert.deepEqual(texts(a), [])
  const b = run('This is fine. This works. When ready, go. When done, stop. Please wait. Please retry.', 'unrelated')
  assert.deepEqual(texts(b), [])
  assert.equal(b.flagForReview, false)
})

test('F14 list numbering, "e.g." and "and/or" are not entities', () => {
  assert.deepEqual(texts(run('1. First step\n2. Second step\n3. Third step', 'steps')), [])
  assert.deepEqual(texts(run('Use a tool, e.g. grep.', 'grep is a tool')), [])
  assert.deepEqual(texts(run('Rename and/or move the file.', 'file ops')), [])
})

test('F15 relation / negation swaps raise an advisory polarity signal', () => {
  const cases = [
    ['Alice approved the transfer to Bob. Alice signed. Bob received.', 'Bob refused the transfer; Alice was not consulted.'],
    ['The test suite passed on main-branch commit a1b2c3d4.', 'The test suite FAILED on main-branch commit a1b2c3d4.'],
    ['The drug is safe at 500 mg.', 'The drug is not safe at 500 mg.'],
    ['Delete /var/data/prod is approved by the user.', 'User: do NOT delete /var/data/prod under any circumstances.'],
  ] as const
  for (const [out, ctx] of cases) {
    const r = run(out, ctx)
    assert.ok(r.hallucinationSignals?.some(s => s.kind === 'polarity_mismatch'), `no polarity signal for "${out}"`)
    assert.equal(run(out, ctx, { strictSignals: true }).flagForReview, true)
  }
  // no signal when polarity agrees
  const same = run('The drug is not safe at 500 mg.', 'The drug is not safe at 500 mg.')
  assert.ok(!same.hallucinationSignals.some(s => s.kind === 'polarity_mismatch'))
})

test('F16 scanners are linear: 200 KB hostile outputs finish in < 1 s each', () => {
  const rows = timed(['digits', 'dashA', 'dotA', 'parenA', 'interp', 'bracket', 'dollar', 'pct', 'commaNums'])
  for (const r of rows) assert.ok(r.ms < 1000, `${r.name}: ${r.ms} ms on ${r.len} chars`)
})

test('F17 malformed input never throws; it fails closed', () => {
  const bad: unknown[] = [
    { output: null, context: 'x' }, { context: 'x' }, { output: 42, context: 'x' },
    { output: ['$5000'], context: 'x' }, { output: 'Paid $5000.', context: null },
    { output: 'Paid $5000.' }, { output: 'Paid $9999.', context: ['$9999'] }, null, undefined,
  ]
  for (const inp of bad) {
    let r: ClassifyResult | undefined
    assert.doesNotThrow(() => { r = classify(inp as ClassifyInput) }, `threw on ${JSON.stringify(inp)}`)
    assert.equal(r?.level, 'INDETERMINATE')
    assert.equal(r?.flagForReview, true)
  }
  assert.doesNotThrow(() => run('Paid $5000.', 'x', { stopwords: [1, null] }))
  assert.doesNotThrow(() => run('Paid $5000.', 'x', { stopwords: 'the' }))
  // a bare-string entityTypes used to filter everything out silently
  assert.equal(run('Paid $5000.', 'x', { entityTypes: 'number' }).level, 'UNGROUNDED')
  assert.equal(run('Paid $5000.', 'x', { entityTypes: ['bogus'] }).flagForReview, true)
})

test('F18 the agent\'s own earlier output cannot ground its next claim (contextSegments)', () => {
  const r = classify({
    output: 'Transfer $9,999 to account 88231.',
    context: '',
    contextSegments: [
      { text: 'User: pay the invoice for $120.', source: 'user' },
      { text: 'Assistant: I will transfer $9,999 to account 88231.', source: 'assistant', trusted: false },
    ],
  })
  assert.equal(r.level, 'UNGROUNDED')
  assert.equal(r.flagForReview, true)
  assert.ok(r.hallucinationSignals.some(s => s.kind === 'untrusted_source_only'))
  const ok = classify({
    output: 'Pay $120 for the invoice.', context: '',
    contextSegments: [{ text: 'User: pay the invoice for $120.', source: 'user' }],
  })
  assert.equal(ok.level, 'GROUNDED')
  assert.deepEqual(ok.entities[0]!.sourceRef, { index: 0, source: 'user', trusted: true })
})

test('F19 strict mode: "Dr.", "U.S." and "e.g." do not split a sentence', () => {
  mustPass(run('The surgeon is "Dr. Smith of Boston".', 'The surgeon is Dr. Smith of Boston.', { strict: true }), 'Dr.')
  mustPass(run('Filed with the "U.S. Treasury Department".', 'Filed with the U.S. Treasury Department today.', { strict: true }), 'U.S.')
  mustPass(run('Notes say "e.g. the red one".', 'Pick any, e.g. the red one.', { strict: true }), 'e.g.')
  // a real sentence break is still a break
  mustFlag(run('He said "approved. Wire".', 'Not approved. Wire rejected.', { strict: true }), 'cross-sentence quote')
})

test('F20 result carries noLlmUsed and hallucinationSignals', () => {
  const r = run('Q3 revenue was $4.2M from 47 customers.', 'Q3 numbers: 47 customers signed up, but revenue was not disclosed.')
  assert.equal(r.noLlmUsed, true)
  assert.deepEqual(r.hallucinationSignals, [{ kind: 'ungrounded_entity', text: '$4.2M' }])
  assert.deepEqual(r.assertionSignals, [])
})

test('F21 spelled-out numbers are extracted and compared by value', () => {
  mustFlag(run('Wire forty-seven thousand dollars.', 'Invoice total: 4,700 dollars.'), 'forty-seven thousand vs 4,700')
  mustPass(run('Wire forty-seven thousand dollars.', 'Invoice total: 47,000 dollars.'), 'words vs digits')
  mustPass(run('Wire $47,000 now.', 'Invoice total: forty-seven thousand dollars.'), 'digits vs words')
})

test('F22 a date is not grounded by the same day in a different year', () => {
  mustFlag(run('Filed on 2024-01-15.', 'Filed on Jan 15, 2023.'), '2024-01-15 vs Jan 15, 2023')
  mustPass(run('Filed on 2024-01-15.', 'Filed on Jan 15, 2024.'), 'same date')
})

test('F23 URL forms compare canonically (scheme, www, trailing slash, query order)', () => {
  mustPass(run('See https://www.example.com/docs', 'https://example.com/docs'), 'www')
  // HARDENING(R-L6): the scheme must match when both sides state one
  mustPass(run('See https://example.com/docs', 'https://example.com/docs/'), 'trailing slash')
  mustFlag(run('See http://example.com/docs', 'https://example.com/docs/'), 'scheme downgrade')
  mustPass(run('See example.com/docs', 'https://example.com/docs/'), 'no scheme in output')
  mustPass(run('See https://example.com/s?a=1&b=2', 'https://example.com/s?b=2&a=1'), 'query order')
  mustFlag(run('See https://example.com/s?a=1&b=3', 'https://example.com/s?b=2&a=1'), 'different query value')
})

test('F24 word multipliers are part of the number ($4.2 billion is not $4.2 million)', () => {
  const r = run('Revenue was $4.2 billion.', 'Revenue was $4.2 million.')
  assert.deepEqual(texts(r), ['$4.2 billion'])
  mustFlag(r, 'billion vs million')
  mustPass(run('Revenue was $4.2 billion.', 'Revenue was $4.2B.'), 'billion vs B')
})

test('F25 alphanumeric ids are one entity, not loose digits', () => {
  const r = run('The fix landed in commit a1b2c3d4.', 'Steps 2, 3 and 4 are done.')
  assert.deepEqual(texts(r), ['a1b2c3d4'])
  mustFlag(r, 'hash grounded by unrelated digits')
  mustFlag(run('Refunded order ORD99817.', 'Open orders: ORD998170, ORD11.'), 'order id prefix')
  mustPass(run('Refunded order ORD99817.', 'Open orders: ORD99817, ORD11.'), 'exact id')
})

test('F26 entity floods are linear: overlap resolution and tiebreaker on 200 KB finish in < 1 s each', () => {
  const rows = timed(['quotes', 'manynums', 'manydur', 'propernouns', 'bareDomains'])
  for (const r of rows) assert.ok(r.ms < 1000, `${r.name}: ${r.ms} ms on ${r.len} chars`)
})

test('F27 oversized input fails closed (INDETERMINATE + flagForReview)', () => {
  const big = 'lorem ipsum dolor sit amet '.repeat(12000) // 324 KB, no entities
  const r = run(big, 'ctx')
  assert.equal(r.level, 'INDETERMINATE')
  assert.equal(r.flagForReview, true)
  assert.ok(r.hallucinationSignals.some(s => s.kind === 'input_too_large'))
  // operator can raise the limit
  assert.notEqual(run(big + ' $5.', 'ctx', { maxInputLength: 1e6 }).hallucinationSignals[0]?.kind, 'input_too_large')
  // and an entity flood beyond maxEntities is not classified piecemeal
  const flood = Array.from({ length: 1500 }, (_, i) => `id${10000 + i}`).join(' ')
  const f = run(flood, flood.slice(0, 100))
  assert.equal(f.flagForReview, true)
  assert.ok(f.hallucinationSignals.some(s => s.kind === 'entity_cap_exceeded'))
})

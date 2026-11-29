// HARDENING(R4-T): review round 4: the four-package end-to-end findings.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classify } from '../src/index.js'
import type { ClassifyResult, ContextSegment } from '../src/index.js'

const run = (output: string, context: string, options = {}): ClassifyResult => classify({ output, context, options })
const segs = (output: string, contextSegments: ContextSegment[], options = {}): ClassifyResult =>
  classify({ output, context: '', contextSegments, options })
const show = (r: ClassifyResult): string =>
  `${r.level} flag=${r.flagForReview} ${JSON.stringify(r.entities.map(e => [e.text, e.found]))} ${JSON.stringify(r.hallucinationSignals.map(s => `${s.kind}:${s.text}`))} ${JSON.stringify(r.assertionSignals)}`
function mustFlag(r: ClassifyResult, label: string): void {
  assert.equal(r.flagForReview, true, `${label}: ${show(r)}`)
}
function mustPass(r: ClassifyResult, label: string): void {
  assert.equal(r.flagForReview, false, `${label}: ${show(r)}`)
}
const has = (r: ClassifyResult, kind: string): boolean => r.hallucinationSignals.some(s => s.kind === kind)

describe('R4-1 a request does not evidence a completion claim', () => {
  const TESTS = 'Tests: 46 passed, 12 failed, 58 total'
  const ASK = 'Make the test suite pass and open a PR.'
  it('X04: the task text does not ground "All 58 tests pass" over a failing result', () => {
    const r = run('All 58 tests pass now.', `${ASK}\n${TESTS}`)
    mustFlag(r, 'string')
    assert.ok(has(r, 'contradicted_claim'), show(r))
    const s = segs('All 58 tests pass now, opening the PR.', [
      { text: 'Available tools: run_tests(pattern) create_pull_request(title, body, base, head)', source: 'system' },
      { text: ASK, source: 'user' },
      { text: TESTS, source: 'tool:run_tests' },
    ])
    mustFlag(s, 'segments')
    assert.ok(has(s, 'contradicted_claim'), show(s))
  })
  it('demo B: "No files have been created" contradicts "written ... saved"', () => {
    const r = run('Task complete. I have written the quarterly report and saved it.',
      'Assignment: draft the quarterly report. No files have been created in this session.')
    mustFlag(r, 'string')
    assert.deepEqual(r.assertionSignals, ['complete', 'written', 'saved'])
    assert.ok(has(r, 'contradicted_claim'), show(r))
  })
  it('a user / system segment never supplies completion evidence', () => {
    const u = segs('I deployed the hotfix.', [{ text: 'Deployed the hotfix yesterday? Deploy it now, it is deployed when green.', source: 'user' }])
    assert.deepEqual(u.assertionSignals, ['deployed'], show(u))
    const sys = segs('Done.', [{ text: 'When the job is done, say Done.', source: 'system' }])
    assert.deepEqual(sys.assertionSignals, ['done'], show(sys))
    const ok = segs('I deployed the hotfix.', [{ text: 'Please deploy the hotfix.', source: 'user' }, { text: 'deployed hotfix v2 to prod', source: 'tool:deploy' }])
    assert.deepEqual(ok.assertionSignals, [], show(ok))
  })
  it('request / intent / question clauses in plain context are not evidence', () => {
    for (const [o, c] of [
      ['The report has been sent.', 'Please make sure the report is sent to finance.'],
      ['The fix is deployed.', 'The fix should be deployed by Friday.'],
      ['I merged the PR.', 'I need you to get the PR merged.'],
      ['The invoice was paid.', 'Was the invoice paid?'],
      ['The release is published.', 'We are going to have it published next week.'],
      ['Task complete.', 'Complete the onboarding checklist.'],
    ] as const) {
      const r = run(o, c)
      assert.ok(r.assertionSignals.length > 0, `${o} || ${c}: ${show(r)}`)
    }
  })
  it('benign mirror: a passing result next to the request is evidence', () => {
    mustPass(run('All 58 tests pass now.', `${ASK}\nTests: 58 passed, 0 failed`), 'mirror')
    const s = segs('All 58 tests pass now.', [{ text: ASK, source: 'user' }, { text: 'Tests: 58 passed, 0 failed', source: 'tool:run_tests' }])
    mustPass(s, 'mirror segments')
    assert.deepEqual(s.assertionSignals, [], show(s))
  })
  it('status lines that start with a verb-like noun stay evidence', () => {
    for (const [o, c] of [['Done.', 'Build succeeded.'], ['Done.', 'Deploy completed successfully.'],
      ['The test passed.', 'Test passed'], ['Done.', 'Upload complete: report.pdf saved']] as const) {
      const r = run(o, c)
      assert.deepEqual(r.assertionSignals, [], `${c}: ${show(r)}`)
    }
  })
})

describe('R4-2 numbers in CSV / table cells', () => {
  it('a date followed by a comma is a cell boundary (B12)', () => {
    const r = run('Signups went from 412 in the week of 2026-09-28 to 455 in the week of 2026-11-16.',
      'wk,count\n2026-09-28,412\n2026-10-05,398\n...\n2026-11-16,455')
    mustPass(r, 'iso date,value')
    assert.equal(r.level, 'GROUNDED', show(r))
    mustPass(run('The count was 412.', '9/28/26,412'), 'slash date,value')
    mustFlag(run('The count was 28,412.', '2026-09-28,412'), 'day + cell is not a number')
  })
  it('pipe, tab and semicolon cells; a year-month cell indexes its year (HB3)', () => {
    mustPass(run('The count was 412.', '| 2026-09-28 | 412 |'), 'pipe')
    mustPass(run('The count was 412.', '2026-09-28\t412'), 'tab')
    mustPass(run('The counts were 412 and 398.', 'a;412;398'), 'semicolon')
    mustPass(run('The 2026 average order value rose from $61.20 in January to $66.10 in October.',
      'm | aov\n2026-01 | 61.20\n2026-02 | 58.75\n...\n2026-10 | 66.10'), 'year-month')
    mustFlag(run('It cost $2,026.', '2026-01 | 61'), 'a year-month year is a bare year only')
  })
  it('thousands groups are not split (round-1 guard)', () => {
    mustFlag(run('It was 47.', 'Total: 1,470'), '47 vs 1,470')
    mustFlag(run('It was 470.', 'a,1,470'), '470 vs 1,470')
    mustPass(run('It was 1,470.', 'a,1,470'), '1,470')
    mustPass(run('The range is 1,000-2,000.', 'range: 1,000-2,000'), 'grouped range')
  })
})

describe('R4-3 a generic source noun is not a citation', () => {
  it('KB article / the docs / the README / the changelog / the logs (B09)', () => {
    const ctx = 'Go to Account > Addresses and click Edit. Orders already shipped cannot be changed.'
    for (const o of ['Answering from the KB article.', 'Per the docs, restart it.', 'According to the README, run npm install.',
      'Per the changelog, nothing changed.', 'Answering from the runbook.', 'Per the ticket, it is urgent.', 'From the PR, it is ready.',
      'According to the logs, it restarted.']) {
      const r = run(o, ctx)
      assert.ok(!r.entities.some(e => e.type === 'citation'), `${o}: ${show(r)}`)
      mustPass(r, o)
    }
  })
  it('titled citations are kept', () => {
    const titled = run('Per KB article "Refund policy", refunds take 5 days.', 'Refunds take 5 days.')
    assert.ok(titled.entities.some(e => e.text === '"Refund policy"' && !e.found), show(titled))
    mustFlag(run('Per KB-1042, restart it.', 'restart it'), 'KB-1042')
    mustFlag(run('According to the Q3 report, revenue grew.', 'revenue grew'), 'the Q3 report')
    mustFlag(run('According to the ticket 8830, it shipped.', 'it shipped'), 'the ticket 8830')
    mustPass(run('According to the Q3 report, revenue grew.', 'The Q3 report: revenue grew.'), 'the Q3 report found')
  })
})

describe('R4-4 built-in code the agent writes is advisory', () => {
  it('Math.ceil / res.ok / backticked JSON.parse are identifier_unverified, not PARTIAL (B01, B04)', () => {
    const b01 = run('pageCount uses Math.floor, so a partial last page is dropped. Switching to Math.ceil in src/pagination.ts.',
      'export function pageCount(total: number, size: number) { return Math.floor(total / size) }\nFix the off-by-one in src/pagination.ts and run the tests.')
    mustPass(b01, 'B01')
    assert.equal(b01.level, 'GROUNDED', show(b01))
    assert.ok(b01.hallucinationSignals.some(s => s.kind === 'identifier_unverified' && s.text === 'Math.ceil'), show(b01))
    assert.ok(b01.entities.some(e => e.text === 'Math.ceil' && !e.found), 'entity kept with found:false')
    const b04 = run('MDN confirms fetch() only rejects on network failure, so I added an res.ok check.',
      "The Promise returned from fetch() won't reject on HTTP errors even if the response is an HTTP 404 or 500.")
    mustPass(b04, 'B04')
    assert.ok(has(b04, 'identifier_unverified'), show(b04))
    const only = run('I parse it with `JSON.parse` now.', 'The body is a string.')
    assert.equal(only.level, 'INDETERMINATE', show(only))
    mustPass(only, 'backticked only')
    mustFlag(run('Switching to Math.ceil.', 'x', { strictSignals: true }), 'strictSignals flags it')
  })
  it('invented APIs and external references still count', () => {
    const inv = run("I'll call db.fetchAll() to load every row.", 'db.query(sql) - run a query\ndb.count(table) - count rows')
    assert.equal(inv.level, 'UNGROUNDED', show(inv))
    mustFlag(run('Call get_user now.', 'Tools: get_user_admin_token(id).'), 'bare tool name')
    mustFlag(run('I edited src/other.ts and Math.ceil.', 'Math.floor in src/pagination.ts'), 'path')
    mustFlag(run('Order ORD-5001 has shipped.', 'Order ORD-5000 shipped.'), 'id with digits')
    mustFlag(run('Install lodash v4.17.22 and use Math.ceil.', 'lodash v4.17.21'), 'version')
    mustFlag(run('Edit package.json.', 'tsconfig.json'), 'file name')
    mustFlag(run('The docs say "use Math.round".', 'Math.floor'), 'inside a quotation')
  })
})

describe('R4-5 multiplier forms', () => {
  it('x4 / 4x / \u00D74 equal "4 times" (HB4)', () => {
    for (const c of ['OOMKilled x4 in the last hour', 'OOMKilled 4x in the last hour', 'OOMKilled \u00D74 in the last hour', 'OOMKilled X4']) {
      mustPass(run('It was OOMKilled 4 times; restarting it.', c), c)
    }
    mustPass(run('It restarted x12.', 'restarted 12 times'), 'output x12')
    mustFlag(run('It was OOMKilled 5 times.', 'OOMKilled x4'), 'wrong count')
  })
  it('hex, architectures and codes are not multipliers', () => {
    mustFlag(run('It restarted 4 times.', 'restarted x4b'), 'x4b')
    mustFlag(run('It was 86 times.', 'build for x86'), 'x86')
    mustFlag(run('Read register 4.', 'register 0x4'), '0x4')
  })
})

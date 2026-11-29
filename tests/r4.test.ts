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

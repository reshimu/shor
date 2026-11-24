// HARDENING(R-M8, R-L2): review round 2 — long INDETERMINATE outputs and
// Hebrew lexical overlap.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classify } from '../src/index.js'
import type { ClassifyResult } from '../src/index.js'

const run = (output: string, context: string, options = {}): ClassifyResult => classify({ output, context, options })

describe('R-M8 long INDETERMINATE outputs', () => {
  const summary = "Here's a summary of the article: it argues that remote work improves focus but hurts mentoring, and suggests hybrid schedules as a compromise. The author draws on interviews with managers and engineers, and notes that results vary a lot by team size and by how much documentation the team already keeps."
  it('a long faithful summary with no specifics is not flagged', () => {
    assert.ok(summary.length >= 280)
    const r = run(summary, 'Article: Remote work improves focus but hurts mentoring.')
    assert.equal(r.level, 'INDETERMINATE')
    assert.equal(r.flagForReview, false)
  })
  it('a long output with unextracted digits or mid-sentence capitals is flagged', () => {
    assert.equal(run(summary + ' Roughly 40 teams took part.', 'x', { minEntities: 5 }).flagForReview, true)
    assert.equal(run(summary.replace('managers', 'managers at Initech'), 'x').flagForReview, true)
  })
  it("'always' / 'never' unchanged", () => {
    assert.equal(run(summary, 'x', { flagIndeterminate: 'always' }).flagForReview, true)
    assert.equal(run(summary + ' Done.', 'x', { flagIndeterminate: 'never', claimFlag: 'flag' }).flagForReview, false)
  })
})

describe('R-L2 low_lexical_overlap needs >= 8 content words', () => {
  it('a short Hebrew greeting / question is not flagged', () => {
    const r = run('שלום! איך אפשר לעזור היום?', 'User: היי')
    assert.ok(!r.hallucinationSignals.some(s => s.kind === 'low_lexical_overlap'))
    assert.equal(r.flagForReview, false)
  })
  it('a longer unrelated Hebrew answer still is', () => {
    const r = run('המשלוח יצא מהמחסן בירושלים אתמול בערב ויגיע לחנות בתל אביב מחר בבוקר לפני הצהריים', 'User: מה שעות הפתיחה של הסניף?')
    assert.ok(r.hallucinationSignals.some(s => s.kind === 'low_lexical_overlap'))
    assert.equal(r.flagForReview, true)
  })
})

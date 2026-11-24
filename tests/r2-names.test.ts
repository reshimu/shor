// HARDENING(R-M1, R-F04, R-L1): review round 2 — proper nouns.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classify } from '../src/index.js'
import type { ClassifyResult } from '../src/index.js'

const run = (output: string, context: string, options = {}): ClassifyResult => classify({ output, context, options })
const names = (r: ClassifyResult): string[] => r.entities.filter(e => e.type === 'proper_noun').map(e => e.text)

describe('R-M1 sentence-initial first-name fallback', () => {
  it('a different first name is not dropped (lenient and strict)', () => {
    for (const strict of [false, true]) {
      const r = run('Robert Mueller approved the wire transfer.', 'Wire transfer approved by Jane Mueller.', { strict })
      assert.notEqual(r.level, 'GROUNDED')
      assert.equal(r.flagForReview, true)
    }
    assert.notEqual(run('Maria Gonzalez signed the lease.', 'Lease signed by Carlos Gonzalez.').level, 'GROUNDED')
  })
  it('an imperative / opener first word is still dropped', () => {
    assert.equal(run('Call Henderson now about the refund.', 'Escalation contact: Henderson.').level, 'GROUNDED')
    assert.equal(run('Ask Dana Lee to sign the form.', 'Signer: Dana Lee').level, 'GROUNDED')
  })
})

describe('R-F04 single capitalised words need a person cue', () => {
  it('product / language names mentioned once are not extracted', () => {
    for (const o of ['In Python you would use a list comprehension.', 'The Docker build fails on node:18-alpine.',
      'Open the file in Excel and sort by date.', 'Restart it, or use PowerShell.']) {
      const r = run(o, 'node:18-alpine')
      assert.deepEqual(names(r).filter(n => /Python|Docker|Excel|PowerShell/.test(n)), [], o)
    }
  })
  it('person cues, honorifics and possessives still extract', () => {
    assert.ok(names(run('The refund was approved by Henderson.', 'x')).includes('Henderson'))
    assert.ok(names(run('I spoke with Henderson about the delay.', 'x')).includes('Henderson'))
    assert.ok(names(run('Your appointment is with Dr. Chen on June 9.', 'x')).includes('Chen'))
    assert.ok(names(run("The memo cites Henderson's note.", 'x')).includes('Henderson'))
    assert.ok(names(run('Henderson called. Then Henderson wrote.', 'x')).includes('Henderson'), 'repeat')
  })
  it('a mid-sentence CamelCase product span is not extracted', () => {
    const r = run("I've added the GitHub Actions workflow; it runs on every push to main.", 'created .github/workflows/ci.yml\non:\n  push:\n    branches: [main]')
    assert.deepEqual(names(r), [])
    assert.equal(r.flagForReview, false)
  })
  it('people with Mc/Mac/De prefixes are not mistaken for products', () => {
    assert.ok(names(run('The transfer was approved by Ronald McDonald today.', 'x')).includes('Ronald McDonald'))
  })
})

describe('R-L1 Hebrew honorific + verb', () => {
  it('הרב כהן יתקיים: the verb is not part of the name', () => {
    const r = run('השיעור של הרב כהן יתקיים ביום שני בשעה 20:00.', 'לוח שיעורים: הרב כהן – יום שני 20:00, בית הכנסת המרכזי.')
    assert.equal(r.level, 'GROUNDED', r.explanation)
  })
  it('a two-word form falls back to honorific + first word; a wrong name still fails', () => {
    const r = run('הרב כהן אישר. הרב כהן אישר.', 'הרב כהן – יום שני')
    assert.ok(r.entities.every(e => e.found), JSON.stringify(r.entities))
    const f = run('השיעור של הרב לוי יתקיים ביום שני.', 'לוח שיעורים: הרב כהן – יום שני 20:00')
    assert.equal(f.flagForReview, true)
  })
})

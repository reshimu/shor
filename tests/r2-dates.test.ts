// HARDENING(R-M3): review round 2 — dateOrder and year handling.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classify } from '../src/index.js'
import type { ClassifyResult } from '../src/index.js'

const run = (output: string, context: string, options = {}): ClassifyResult => classify({ output, context, options })
const level = (o: string, c: string, opts = {}): string => run(o, c, opts).level

describe('R-M3 ambiguous numeric dates', () => {
  const OUT = 'Payment is due 4/3/2026.'
  const ISO = 'Invoice (US customer): payment due 2026-03-04.'
  it("default 'either' keeps 0.2.0 behaviour", () => {
    assert.equal(level(OUT, ISO), 'GROUNDED')
    assert.equal(level(OUT, 'Payment due 3 April 2026.'), 'GROUNDED')
  })
  it("'mdy' / 'dmy' accept only that reading", () => {
    assert.equal(level(OUT, ISO, { dateOrder: 'mdy' }), 'UNGROUNDED') // 4/3 = April 3
    assert.equal(level(OUT, ISO, { dateOrder: 'dmy' }), 'GROUNDED') // 4/3 = 4 March
    assert.equal(level(OUT, 'Payment due April 3, 2026.', { dateOrder: 'mdy' }), 'GROUNDED')
    assert.equal(level(OUT, 'Payment due April 3, 2026.', { dateOrder: 'dmy' }), 'UNGROUNDED')
  })
  it('an ambiguous CONTEXT date follows the option too', () => {
    assert.equal(level('Due March 4, 2026.', 'due 4/3/2026', { dateOrder: 'mdy' }), 'UNGROUNDED')
    assert.equal(level('Due March 4, 2026.', 'due 4/3/2026', { dateOrder: 'dmy' }), 'GROUNDED')
  })
  it('identical text and unambiguous forms ground under every option', () => {
    for (const dateOrder of ['mdy', 'dmy', 'either']) {
      assert.equal(level(OUT, 'due 4/3/2026', { dateOrder }), 'GROUNDED')
      assert.equal(level('Due 13/4/2026.', 'due 2026-04-13', { dateOrder: dateOrder === 'mdy' ? 'either' : dateOrder }), 'GROUNDED')
      assert.equal(level('Due 5/5/2026.', 'due 2026-05-05', { dateOrder }), 'GROUNDED')
    }
  })
  it('an invalid dateOrder falls back to either', () => {
    assert.equal(level(OUT, ISO, { dateOrder: 'ymd' }), 'GROUNDED')
  })
})

describe('R-M3 year required when the output states one', () => {
  // HARDENING(R3-6): round 3 replaced "not found" by an advisory signal (the
  // year is checked against the rest of the segment first).
  it('a context date without a year: year_unverified (advisory), flagged under strictSignals', () => {
    const r = run('Renewal is on January 15, 2031.', 'Your renewal is on Jan 15.')
    assert.ok(r.hallucinationSignals.some(s => s.kind === 'year_unverified'))
    assert.equal(run('Renewal is on January 15, 2031.', 'Your renewal is on Jan 15.', { strictSignals: true }).flagForReview, true)
    assert.equal(level('Renewal is on January 15, 2031.', 'Renewal on Jan 15. Term: 2031.'), 'GROUNDED')
  })
  it('an output date without a year still matches a context date with one', () => {
    assert.equal(level('Your subscription renews on April 1.', 'next_renewal: April 1, 2026'), 'GROUNDED')
  })
})

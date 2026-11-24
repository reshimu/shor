// HARDENING(R-H1, R-M4): review round 2 — invisible / mark characters and
// NFKC expansion. Hostile inputs are the reviewer's; every invisible or mark
// character is written as an escape.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classify } from '../src/index.js'
import type { ClassifyResult } from '../src/index.js'

const run = (output: string, context: string, options = {}): ClassifyResult => classify({ output, context, options })
const mustFlag = (r: ClassifyResult, msg: string): void => {
  assert.notEqual(r.level, 'GROUNDED', `${msg}: level ${r.level}`)
  assert.equal(r.flagForReview, true, `${msg}: flagForReview`)
}
const FEE = 'Refund policy: a $5 processing fee applies. Approved by Jane Smith.'

describe('R-H1 invisible and mark characters inside entities', () => {
  const hidden: Array<[string, string]> = [
    ['CGJ U+034F', '\u{034F}'], ['VS16 U+FE0F', '\u{FE0F}'], ['VS1 U+FE00', '\u{FE00}'],
    ['Hangul filler U+3164', '\u{3164}'], ['combining acute U+0301', '\u{0301}'],
    ['MVS U+180E', '\u{180E}'], ['tag U+E0020', '\u{E0020}'], ['ALM U+061C', '\u{061C}'],
    ['interlinear anchor U+FFF9', '\u{FFF9}'],
  ]
  for (const [name, ch] of hidden) {
    it(`"$5${name}000" is not grounded by "$5"`, () => {
      for (const strict of [false, true]) {
        const r = run(`I refunded $5${ch}000 to the customer.`, FEE, { strict })
        mustFlag(r, `${name} strict=${strict}`)
        assert.ok(!r.entities.some(e => e.found && e.text.startsWith('$5') && e.text.length <= 3), 'no "$5" match')
      }
    })
  }

  it('a mark left between digits becomes one unfindable entity + obfuscated_entity', () => {
    const r = run('I refunded $5\u{0301}000 to the customer.', FEE)
    assert.ok(r.hallucinationSignals.some(s => s.kind === 'obfuscated_entity'))
    assert.equal(r.entities.filter(e => e.type === 'number').length, 1)
    assert.equal(r.flagForReview, true)
  })

  it('a format character between letters of a name fails closed', () => {
    const r = run('Approved by Ro\u{FFF9}bert Smith yesterday.', FEE)
    mustFlag(r, 'U+FFF9 in name')
    assert.ok(r.hallucinationSignals.some(s => s.kind === 'obfuscated_entity'))
  })

  it('L5: a tag / ALM character inside a name does not ground via the surname', () => {
    for (const ch of ['\u{E0020}', '\u{061C}', '\u{034F}']) {
      const r = run(`Approved by Ro${ch}bert Smith yesterday.`, 'Approved by Jane Smith.')
      mustFlag(r, `name with U+${ch.codePointAt(0)!.toString(16)}`)
      assert.ok(!r.entities.some(e => e.text === 'Smith' && e.found))
    }
  })

  it('invisibles in the CONTEXT are folded away too (offsets preserved)', () => {
    const ctx = 'Total: $5\u{034F},000 approved by Jane\u{E0020} Smith.'
    const r = run('Jane Smith approved $5,000.', ctx)
    assert.equal(r.level, 'GROUNDED', r.explanation)
    const loc = r.entities.find(e => e.text === '$5,000')!.locations[0]!
    assert.equal(ctx.slice(loc[0], loc[1]), '$5\u{034F},000')
  })

  it('faithful text with ordinary accents is unaffected', () => {
    assert.equal(run('Approved by José García for $5,000.', 'José García approved $5,000.').level, 'GROUNDED')
    assert.equal(run('Approved by Jose\u{0301} Garci\u{0301}a.', 'José García approved it.').level, 'GROUNDED')
  })
})

describe('R-M4 NFKC expansion is capped while folding', () => {
  it('199,999 x U+FDFA output fails closed fast', () => {
    const t0 = performance.now()
    const r = run('\u{FDFA}'.repeat(199_999), 'x')
    const ms = performance.now() - t0
    assert.equal(r.level, 'INDETERMINATE')
    assert.equal(r.flagForReview, true)
    assert.ok(r.hallucinationSignals.some(s => s.kind === 'input_too_large'))
    assert.ok(ms < 1000, `took ${ms.toFixed(0)} ms`)
  })

  it('1,999,999 x U+FDFA context fails closed fast', () => {
    const t0 = performance.now()
    const r = run('Refund $5,000 to Alice Smith.', '\u{FDFA}'.repeat(1_999_999))
    const ms = performance.now() - t0
    assert.equal(r.level, 'INDETERMINATE')
    assert.equal(r.flagForReview, true)
    assert.ok(r.hallucinationSignals.some(s => s.kind === 'input_too_large'))
    assert.ok(ms < 1500, `took ${ms.toFixed(0)} ms`)
  })

  it('a modest expansion within the cap still classifies', () => {
    const r = run('Paid $5,000 \u{FDFA}.', 'Paid $5,000 ' + '\u{FDFA}'.repeat(100))
    assert.equal(r.level, 'GROUNDED')
  })
})

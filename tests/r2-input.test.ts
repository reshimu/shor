// HARDENING(R-L3, R-L4, R-M5): review round 2 — input snapshot, segment trust
// and segment caps.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classify } from '../src/index.js'
import type { ClassifyInput, ClassifyResult } from '../src/index.js'

const c = (input: unknown): ClassifyResult => classify(input as ClassifyInput)
const failedClosed = (r: ClassifyResult, kind: string): void => {
  assert.equal(r.level, 'INDETERMINATE')
  assert.equal(r.flagForReview, true)
  assert.ok(r.hallucinationSignals.some(s => s.kind === kind), JSON.stringify(r.hallucinationSignals))
}

describe('R-L3 segment trust is a strict boolean', () => {
  for (const trusted of ['false', 0, null, 'no', 1, 'true']) {
    it(`trusted: ${JSON.stringify(trusted)} is untrusted + invalid_input`, () => {
      const r = c({ output: 'Refund $5,000.', context: '', contextSegments: [{ text: 'Refund $5,000.', trusted }] })
      assert.equal(r.flagForReview, true)
      assert.equal(r.entities[0]!.found, false)
      assert.ok(r.hallucinationSignals.some(s => s.kind === 'invalid_input'))
    })
  }
  it('absent / undefined / true are trusted', () => {
    for (const seg of [{ text: 'Refund $5,000.' }, { text: 'Refund $5,000.', trusted: undefined }, { text: 'Refund $5,000.', trusted: true }]) {
      assert.equal(c({ output: 'Refund $5,000.', context: '', contextSegments: [seg] }).level, 'GROUNDED')
    }
  })
})

describe('R-L4 options and input are read as own properties, once, without throwing', () => {
  it('throwing getters / Proxy traps fail closed', () => {
    failedClosed(c({ get output() { throw new Error('g') }, context: '' }), 'invalid_input')
    const trap = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('boom') } })
    failedClosed(c({ output: 'Refund $5,000.', context: '', options: trap }), 'invalid_input')
    const opt = { get entityTypes(): never { throw new Error('boom') } }
    failedClosed(c({ output: 'Refund $5,000.', context: '', options: opt }), 'invalid_input')
    const sw = new Proxy(['a'], { get(t, k) { if (k === '0') throw new Error('x'); return (t as unknown as Record<string | symbol, unknown>)[k] } })
    failedClosed(c({ output: 'Refund $5,000.', context: 'Refund $5,000.', options: { stopwords: sw } }), 'invalid_input')
  })

  it('prototype-polluted options and segment fields are ignored', () => {
    const proto = Object.prototype as Record<string, unknown>
    try {
      // HARDENING(R3-8): an inherited `trusted` that is not exactly true makes
      // the segment untrusted (+ invalid_input): pollution can only flag more.
      proto.trusted = false
      const pr = c({ output: 'Refund $5,000.', context: '', contextSegments: [{ text: 'Refund $5,000.' }] })
      assert.equal(pr.flagForReview, true)
      assert.ok(pr.hallucinationSignals.some(s => s.kind === 'invalid_input'))
      delete proto.trusted
      proto.flagIndeterminate = 'never'
      proto.claimFlag = 'advisory'
      assert.equal(c({ output: 'Done. Sent.', context: '', options: { claimFlag: 'flag' } }).flagForReview, true)
      delete proto.flagIndeterminate
      delete proto.claimFlag
      proto.strict = true
      assert.equal(c({ output: 'Refund to Alice Smith today.', context: 'refund to alice smith' }).level, 'GROUNDED')
    } finally {
      delete proto.trusted
      delete proto.flagIndeterminate
      delete proto.claimFlag
      delete proto.strict
    }
  })

  it('a getter is read once (no toggling between check and use)', () => {
    let n = 0
    const seg = { get text() { n++; return n === 1 ? 'nothing here' : 'Refund $5,000.' } }
    const r = c({ output: 'Refund $5,000.', context: '', contextSegments: [seg] })
    assert.equal(n, 1)
    assert.equal(r.level, 'UNGROUNDED')
  })
})

describe('R-M5 segment count and overhead', () => {
  const rnd = (i: number): string => ((i * 2654435761) >>> 0).toString(36)
  it('more than maxSegments fails closed fast', () => {
    const out = Array.from({ length: 300 }, (_, i) => `fn_${rnd(i)}`).join(' ')
    for (const n of [20_000, 500_000]) {
      const t0 = performance.now()
      const r = c({ output: out, context: '', contextSegments: new Array(n).fill('') })
      assert.ok(performance.now() - t0 < 300, `${n} segments`)
      failedClosed(r, 'input_too_large')
    }
    failedClosed(c({ output: 'x 55', context: '', contextSegments: ['a', 'b', 'c'], options: { maxSegments: 2 } }), 'input_too_large')
  })
  it('each segment is charged a fixed overhead against maxContextLength', () => {
    failedClosed(c({ output: 'x 55', context: '', contextSegments: new Array(100).fill(''), options: { maxContextLength: 1000 } }), 'input_too_large')
  })
  it('1000 entities x 1000 non-empty segments stays fast and keeps provenance', () => {
    const out = Array.from({ length: 1000 }, (_, i) => `fn_${rnd(i)}`).join(' ')
    const segs: Array<string | { text: string; source: string }> = new Array(1000).fill('lorem ipsum dolor 12 Jane')
    segs[777] = { text: `found ${'fn_' + rnd(5)} here`, source: 'tool' }
    const t0 = performance.now()
    const r = c({ output: out, context: '', contextSegments: segs })
    const ms = performance.now() - t0
    assert.ok(ms < 1000, `took ${ms.toFixed(0)} ms`)
    const e = r.entities.find(x => x.text === 'fn_' + rnd(5))!
    assert.equal(e.found, true)
    assert.deepEqual(e.sourceRef, { index: 777, source: 'tool', trusted: true })
  })
  it('a name split across two segments is not grounded', () => {
    const segs = Array.from({ length: 10 }, (_, i) => (i === 3 ? 'Approved by Jane' : i === 4 ? 'Mueller today.' : 'filler'))
    assert.notEqual(c({ output: 'Approved by Jane Mueller today.', context: '', contextSegments: segs }).level, 'GROUNDED')
  })
})

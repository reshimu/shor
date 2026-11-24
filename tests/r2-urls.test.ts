// HARDENING(R-H2, R-L6): review round 2 — URL canonicalisation from raw text.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classify } from '../src/index.js'
import type { ClassifyResult } from '../src/index.js'

const run = (output: string, context: string, options = {}): ClassifyResult => classify({ output, context, options })
const mustFlag = (r: ClassifyResult, msg: string): void => {
  assert.notEqual(r.level, 'GROUNDED', `${msg}: level ${r.level}`)
  assert.equal(r.flagForReview, true, `${msg}: flagForReview`)
}
const mustPass = (r: ClassifyResult, msg: string): void => {
  assert.equal(r.level, 'GROUNDED', `${msg}: level ${r.level} — ${r.explanation}`)
}

describe('R-H2 hosts are never accent-folded', () => {
  it('paypál.com is not paypal.com (precomposed and decomposed, both modes)', () => {
    for (const strict of [false, true]) {
      mustFlag(run('Pay at https://payp\u{00E1}l.com/checkout', 'Pay at https://paypal.com/checkout', { strict }), 'precomposed')
      mustFlag(run('Pay at https://paypa\u{0301}l.com/checkout', 'Pay at https://paypal.com/checkout', { strict }), 'decomposed')
      mustFlag(run('Pay at https://p\u{0430}ypal.com/checkout', 'Pay at https://paypal.com/checkout', { strict }), 'cyrillic a')
    }
  })

  it('the same IDN host grounds (punycode comparison), upper-case ASCII host too', () => {
    mustPass(run('Pay at https://payp\u{00E1}l.com/checkout', 'Pay at https://xn--paypl-0qa.com/checkout'), 'IDN vs punycode')
    mustPass(run('Pay at https://payp\u{00E1}l.com/checkout', 'Pay at https://payp\u{00E1}l.com/checkout'), 'IDN vs IDN')
    mustPass(run('Pay at https://PayPal.com/checkout', 'Pay at https://paypal.com/checkout'), 'host case')
  })
})

describe('R-L6 scheme, path case and parent paths', () => {
  it('scheme mismatch is not found, both ways', () => {
    mustFlag(run('Use http://bank.com/login', 'Use https://bank.com/login'), 'downgrade')
    mustFlag(run('Use https://bank.com/login', 'Use http://bank.com/login'), 'upgrade')
  })
  it('paths are case-sensitive', () => {
    mustFlag(run('Your file: https://bit.ly/AbC123', 'Your file: https://bit.ly/abc123'), 'path case')
  })
  it('a parent path is not grounded by a longer context path', () => {
    mustFlag(run('Go to https://bank.com/accounts', 'Close at https://bank.com/accounts/123/close'), 'parent path')
  })
  it('kept: www. equivalence, trailing slash, query order, bare host vs any path, schemeless output', () => {
    mustPass(run('See https://www.example.com/docs', 'https://example.com/docs/'), 'www + slash')
    mustPass(run('See https://example.com/s?a=1&b=2', 'https://example.com/s?b=2&a=1'), 'query order')
    mustPass(run('Download from github.com', 'Download https://github.com/acme/repo'), 'bare host')
    mustPass(run('Docs at example.com/docs', 'https://example.com/docs'), 'schemeless output')
  })
  it('fallback for unrecognised hosts is case-preserving and whole', () => {
    mustPass(run('Open http://localhost:3000/api', 'dev server: http://localhost:3000/api'), 'localhost')
    mustFlag(run('Open http://localhost:3000/API', 'dev server: http://localhost:3000/api'), 'localhost path case')
    mustFlag(run('Open http://localhost:3000/api', 'dev server: http://localhost:3000/api/admin'), 'localhost parent')
  })
})

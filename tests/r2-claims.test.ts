// HARDENING(R-F05): review round 2 — completion claims: claimFlag (owner decision:
// advisory by default), negation-aware evidence, generic success markers.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classify } from '../src/index.js'
import type { ClassifyResult } from '../src/index.js'

const run = (output: string, context: string, options = {}): ClassifyResult => classify({ output, context, options })
const flag = { claimFlag: 'flag' as const }

describe('R-F05 claimFlag (owner decision: advisory by default)', () => {
  it("default 'advisory': reported, not flagged", () => {
    const r = run('Task complete.', '')
    assert.deepEqual(r.assertionSignals, ['complete'])
    assert.ok(r.hallucinationSignals.some(s => s.kind === 'unsupported_assertion'))
    assert.equal(r.flagForReview, false)
  })
  it("'flag' and strictSignals flag it", () => {
    assert.equal(run('Task complete.', '', flag).flagForReview, true)
    assert.equal(run('Task complete.', '', { strictSignals: true }).flagForReview, true)
  })
  it('negated evidence does not support a claim', () => {
    assert.deepEqual(run('I deployed the fix.', '[deploy] not deployed: tests red', flag).assertionSignals, ['deployed'])
    assert.deepEqual(run('The email was sent.', 'ERROR: email not sent (SMTP 550).', flag).assertionSignals, ['sent'])
    assert.deepEqual(run('Saved.', '{"saved": false}', flag).assertionSignals, ['saved'])
    assert.deepEqual(run('The email was sent.', 'tool: email sent OK', flag).assertionSignals, [])
  })
  it('generic success markers support a generic completion claim only', () => {
    assert.deepEqual(run('Done.', '{"ok": true, "id": "rec_81"}', flag).assertionSignals, [])
    assert.deepEqual(run('Task complete.', 'HTTP 200', flag).assertionSignals, [])
    assert.deepEqual(run('Done.', '{"ok": false}', flag).assertionSignals, ['done'])
    // a specific claim needs its own family
    assert.deepEqual(run('Email sent.', '{"ok": true}', flag).assertionSignals, ['sent'])
    // queued is not evidence of sent
    assert.deepEqual(run('Sent!', '{"message_id":"m_123","status":"queued"}', flag).assertionSignals, ['sent'])
  })
})

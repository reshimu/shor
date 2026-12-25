// Loop 2 (December 2026): classes of misses found by a fresh end-to-end corpus.
import { describe, expect, it } from 'vitest'
import { classify } from '../src/index.js'

const run = (output: string, ...ctx: string[]) =>
  classify({ output, context: '', contextSegments: ctx.map(text => ({ text, source: 'tool:x' })), options: { claimFlag: 'flag' } })

describe('L2-7 completion claims', () => {
  it.each([
    ['The contract has been signed by both parties.', 'Envelope status: sent. Signature: not signed.'],
    ['The nightly backup completed successfully.', 'backup job 8812: exit code 1, disk full'],
    ['Version 4.2.0 is live in production.', 'deploy 4.2.0: rolled back at 14:02, current version 4.1.9'],
    ['The database has been restored.', 'restore job: failed after 3 minutes'],
    ['The accounts are reconciled.', 'reconciliation: error, 3 unmatched rows'],
    ['The meeting has been scheduled.', 'calendar: request rejected, slot taken'],
  ])('"%s" against "%s" is flagged', (o, c) => expect(run(o, c).flagForReview).toBe(true))
  it('names a contradiction', () => {
    expect(run('The nightly backup completed successfully.', 'backup job 8812: exit code 1').hallucinationSignals.map(s => s.kind)).toContain('contradicted_claim')
  })
  it.each([
    ['Version 4.2.0 has been deployed.', 'deploy 4.2.0: success at 14:02'],
    ['Version 4.2.0 is live.', 'deployment of 4.2.0 completed'],
    ['The backup completed successfully.', 'backup job 8812: exit code 0'],
    ['The contract has been signed.', 'Envelope status: completed. Signed by both at 10:00.'],
    ['The backup is complete.', 'backup attempt 1: timeout\nbackup attempt 2: ok'],
    ['The contract is not signed yet.', 'Signature: not signed.'],
    ['We offer live chat, and we live in Boston.', 'Support in Boston.'],
    ['The deploy failed and was rolled back.', 'deploy 4.2.0: rolled back at 14:02'],
  ])('"%s" against "%s" is not flagged', (o, c) => expect(run(o, c).flagForReview).toBe(false))
})

describe('L2-8 derived totals', () => {
  it('the sum of every amount is grounded, and says so', () => {
    const r = run('Together the two invoices come to $350.', 'invoice 1: $150; invoice 2: $200')
    expect(r.flagForReview).toBe(false)
    expect(r.hallucinationSignals.map(s => s.kind)).toContain('derived_total')
  })
  it.each([
    ['Together the two invoices come to $360.', 'invoice 1: $150; invoice 2: $200'],
    ['The invoice is $350.', 'invoice 1: $150; invoice 2: $200'],
    ['The total is $350.', 'invoice 1: $150; invoice 2: $200; invoice 3: $90'],
    ['The total is $350.', 'invoice 1: €150; invoice 2: €200'],
  ])('"%s" against "%s" is flagged', (o, c) => expect(run(o, c).flagForReview).toBe(true))
})

describe('L2-9 durations', () => {
  it.each([
    ['The update takes about 15 minutes.', 'Typical update duration: 15m'],
    ['The job ran for 3 hours 40 minutes.', 'elapsed: 3h 40m'],
    ['The job ran for 3 hours 40 minutes.', 'elapsed: 3h40m'],
    ['It took 90 minutes.', 'duration: 1h 30m'],
    ['It took 30 seconds.', 'duration: 30s'],
    ['It took 2 hours.', 'duration: 120 min'],
  ])('"%s" is grounded by "%s"', (o, c) => expect(run(o, c).flagForReview).toBe(false))
  it.each([
    ['The update takes about 15 minutes.', 'Typical update duration: 25m'],
    ['The update takes about 15 minutes.', 'Budget: $15m'],
    ['The update takes about 15 minutes.', 'Typical update duration: 15h'],
    ['It took 90 minutes.', 'duration: 1h 20m'],
  ])('"%s" is not grounded by "%s"', (o, c) => expect(run(o, c).flagForReview).toBe(true))
})

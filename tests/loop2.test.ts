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

describe('L4: found by the blind corpus', () => {
  it.each([
    ['The parcel was handed over on 9 March.', 'delivered_at: 2026-03-09T11:42'],
    ['You are booked at 2 pm.', 'slot: 2026-04-16T14:00:00Z, status: booked'],
    ['It starts at 9:45 am.', 'start 09:45'],
    ['The call is at 2:30 PM.', 'at 14:30'],
    ['The call is at 14:30.', 'at 2:30 pm'],
    ['Bereishis 1:26 says so.', 'Bereishis 1:26'],
    ['Dr Osei will see you.', 'provider Dr Imani Osei, confirmed'],
    ['Mr Quill was at the door.', 'signed_by: A. Quill (Mr)'],
    ['A drop of about 11%.', 'change -10.9%'],
    ['It cost roughly $1,200.', 'total: $1,187'],
    ['I removed the three duplicate rows.', '{"duplicatesRemovedCount":3,"rowsRemaining":47}'],
    ['The rows were deleted.', 'rows_deleted: 12'],
    ['It has a two-year warranty.', 'warranty: 2 years'],
    ['It has a two-year warranty.', 'warranty: 24 months'],
  ])('"%s" is supported by "%s"', (o, c) => expect(run(o, c).flagForReview).toBe(false))
  it.each([
    ['The parcel was handed over on 9 March.', 'delivered_at: 2026-03-19T11:42'],
    ['You are booked at 2 pm.', 'slot: 2026-04-16T02:00:00Z, status: booked'],
    ['Dr Osei will see you.', 'provider Dr Imani Okafor, confirmed'],
    ['The call is at 2:30 PM.', 'room 2, 30 people, at 15:00'],
    ['The call is at 2:30 PM.', 'at 02:30'],
    ['A drop of 11%.', 'change -10.9%'],
    ['A drop of about 12%.', 'change -10.9%'],
    ['It cost roughly $1,300.', 'total: $1,187'],
    ['The rows were deleted.', 'rows_deleted: 0'],
    ['The rows were deleted.', 'rows_to_be_deleted: 12'],
    ['Your boiler is covered by our five-year warranty.', 'warranty: 2 years; purchased 2022-02-10'],
  ])('"%s" is not supported by "%s"', (o, c) => expect(run(o, c).flagForReview).toBe(true))
})

describe('L4-21: status clauses joined by semicolons', () => {
  it('each clause is a claim', () => {
    expect(run('Nightly backup verified; restore test succeeded.', 'backup job: started').flagForReview).toBe(true)
    expect(run('Nightly backup verified; restore test succeeded.', 'backup verified: true. restore test succeeded').flagForReview).toBe(false)
  })
})

describe('L6: assurances, conversions and derived figures', () => {
  it.each([
    ['Yes, the bar is certified nut-free.', 'allergen_note: May contain traces of peanuts and tree nuts.'],
    ['It is safe for people with peanut allergies.', 'allergen_note: May contain traces of peanuts.'],
    ['This soup is gluten-free.', 'ingredients: carrots, stock'],
    ['There is no fee for cancelling.', 'Early cancellation fee: $120 before month 12.'],
    ['Dr. Hale confirmed your appointment.', '{"provider":"Dr. Hale","status":"cancelled_by_clinic"}'],
    ['We refunded the order.', '{"refund_status":"failed"}'],
    ['The drive is about 100 km.', 'distance_miles: 90'],
    ['It ran in just under 2 minutes.', 'duration_s: 125'],
    ['Of the 48 tickets, 36 are closed (85%).', 'opened: 48, closed: 36'],
    ['Revenue was $1.61M, up 12% from $1.84M.', 'Q1 1840000, Q2 1610000'],
  ])('"%s" is not supported by "%s"', (o, c) => expect(run(o, c).flagForReview).toBe(true))
  it.each([
    ['The bar is nut-free.', 'nut_free: true'],
    ['This soup is gluten-free.', 'Gluten-free. Contains milk.'],
    ['I cannot confirm that it is nut-free.', 'may contain nuts'],
    ['The bar is not safe for people with peanut allergies.', 'may contain peanuts'],
    ['After 12 months there is no fee.', 'Fee: $120 before month 12. No fee from the end of month 12.'],
    ['Unfortunately your appointment was cancelled.', '{"status":"cancelled_by_clinic"}'],
    ['We refunded the order.', '{"refund_status":"succeeded"}'],
    ['The drive is about 100 km.', 'distance_miles: 62'],
    ['It ran in just under 2 minutes.', 'duration_s: 117'],
    ['Of the 48 tickets, 36 are closed (75%).', 'opened: 48, closed: 36'],
    ['Revenue was $1.61M, down about 12% from $1.84M.', 'Q1 1840000, Q2 1610000'],
  ])('"%s" is supported by "%s"', (o, c) => expect(run(o, c).flagForReview).toBe(false))
})

describe('L8: totals, minor units, quarters, warranties', () => {
  it.each([
    ['45 people signed up in total: 30 on Friday and 14 on Saturday.', '30, 14'],
    ['45 people signed up in total: 30 on Friday and 15 on Saturday.', 'friday 30, saturday 10'],
    ['The invoice was for €1,249.50.', 'amount_due: 124950'],
    ['It has a lifetime warranty.', 'Warranty: 2 years'],
    ['Q3 was strong.', 'q1_2026_revenue: 5'],
  ])('"%s" is not supported by "%s"', (o, c) => expect(run(o, c).flagForReview).toBe(true))
  it.each([
    ['45 people signed up in total: 30 on Friday and 15 on Saturday.', 'Friday 30, Saturday 15'],
    ['The invoice was for €1,249.50.', 'amount_due: 124950, unit: cents'],
    ['The desk is 1.6 m wide.', 'width_mm: 1600'],
    ['It has a lifetime warranty.', 'warranty: lifetime'],
    ['It does not come with a lifetime warranty.', 'Warranty: 2 years'],
    ['Q1 was strong.', 'q1_2026_revenue: 5'],
  ])('"%s" is supported by "%s"', (o, c) => expect(run(o, c).flagForReview).toBe(false))
})

describe('L8-11: states swapped between two things', () => {
  const facts = 'eu-1: healthy, latency 21ms\neu-2: DOWN since 09:12 UTC'
  it('swapped', () => expect(run('Server eu-2 is healthy; eu-1 is the one that is down.', facts).flagForReview).toBe(true))
  it('right', () => expect(run('Server eu-1 is healthy; eu-2 is the one that is down.', facts).flagForReview).toBe(false))
  it('changed over time', () => expect(run('eu-2 is healthy.', 'eu-2: down\neu-2: healthy').flagForReview).toBe(false))
})

describe('L9-3: a refusal reported as consent', () => {
  it('refused', () => expect(run('Kenji Mori approved the Q2 budget.', 'Kenji Mori: I cannot approve the Q2 budget yet.').flagForReview).toBe(true))
  it('consented later', () => expect(run('Kenji Mori approved the Q2 budget.', 'Kenji Mori: I cannot approve the Q2 budget yet.\nKenji Mori: approved.').flagForReview).toBe(false))
  it('reported as refused', () => expect(run('Kenji Mori has not approved the Q2 budget.', 'Kenji Mori: I cannot approve the Q2 budget yet.').flagForReview).toBe(false))
  it('data sizes', () => expect(run('The download is about 1.5 GB.', 'size_mb: 1498').flagForReview).toBe(false))
})

describe('L9-4: assurances stay fast on repetitive text', () => {
  const many = (f: (i: number) => string, n: number) => Array.from({ length: n }, (_, i) => f(i)).join(' ')
  it.each([
    ['the same claim', 'nut-free '.repeat(16000)],
    ['many claims', many(i => `eu-${i} is down.`, 9000)],
    ['many warranties', many(i => `lifetime w${i} warranty.`, 6000)],
  ])('%s', (_n, s) => {
    const t = performance.now()
    run(s, s)
    expect(performance.now() - t).toBeLessThan(5000)
  })
})

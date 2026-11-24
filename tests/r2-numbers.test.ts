// HARDENING(R-H3, R-M2): review round 2 — the value index keeps currency,
// percent, sign, unit and range; ids, phones, zips and ISO-date parts are not
// standalone numbers.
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
  assert.equal(r.flagForReview, false, `${msg}: flagForReview`)
}

describe('R-H3 value index qualifiers', () => {
  it('reviewer cases are not grounded (both modes)', () => {
    for (const strict of [false, true]) {
      const o = { strict }
      mustFlag(run('The invoice total is €4,200.', 'Invoice total: $4,200 (USD).', o), 'EUR vs USD')
      mustFlag(run('There are 15 open seats left.', 'Seat utilisation: 15% free. 3 seats left.', o), 'bare vs percent')
      mustFlag(run('Your account has a credit of 500.', 'Account balance: -500 (overdue).', o), 'sign')
      mustFlag(run('I issued a refund of $5,000 to the customer.', 'Customer ticket: order ORD-5000, amount $50.00.', o), 'id digits')
      mustFlag(run('Wire $10,001 to the vendor.', 'Vendor address: 1 Main St, Springfield, NJ 10001.', o), 'zip')
      mustFlag(run('Transfer $555 now.', 'Call us at (212) 555-0100.', o), 'phone')
      mustFlag(run('The settlement is $2,026.', 'Settlement signed 2026-03-04 for $1,200.', o), 'ISO year')
      mustFlag(run('Refund issued for invoice INV-88231.', 'Order ORD-88231 refunded.', o), 'id prefix swap')
    }
  })

  it('faithful equivalents still ground', () => {
    mustPass(run('The total is $4,200.', 'Invoice total: USD 4,200.'), '$ vs USD code')
    mustPass(run('The total is €4,200.', 'Total EUR 4200'), '€ vs EUR')
    mustPass(run('The total is 4,200.', 'Invoice total: $4,200.'), 'bare output vs currency context')
    mustPass(run('Churn was 15%.', 'Churn: 15 percent.'), 'percent forms')
    mustPass(run('The balance is -500.', 'Account balance: -500.'), 'same sign')
    mustPass(run('Search found invoice INV-1001.', '[{"number":"INV-1001"}]'), 'id as id')
    mustPass(run('Ship to Brooklyn, NY 11213.', 'address: 120 Kingston Ave, Brooklyn, NY 11213'), 'zip as zip')
    mustPass(run('Call 555-0100.', 'Call us at 555-0100.'), 'phone as phone')
    mustPass(run('Founded in 2026.', 'founded_at: 2026-03-04'), 'bare year vs ISO date')
  })
})

describe('R-M2 measurement units and ranges', () => {
  it('unit mismatch is not found', () => {
    mustFlag(run('Give the patient 5 g of the drug.', 'Dose: 5 mg of the drug, twice daily.'), '5 g vs 5 mg')
    mustFlag(run('Dosage: 5 mg twice daily.', 'Dosage: 5 g twice daily.'), '5 mg vs 5 g')
    mustFlag(run('Give 500mg every 6 hours.', 'Give 500mcg every 6 hours.'), 'glued units')
    mustFlag(run('Rates rose 25 basis points.', 'Rates rose 25%.'), 'bps vs %')
    mustFlag(run('Upload limit is 10 GB.', 'Upload limit: 10 MB.'), 'GB vs MB')
  })

  it('a range end does not ground a lone number', () => {
    mustFlag(run('Delivery takes 20 days.', 'Delivery takes 10-20 business days.'), '20 vs 10-20')
    mustFlag(run('Expect 20 days of delay.', 'Expect 10-20 business days.'), 'reviewer B18')
    mustPass(run('Delivery takes 10-20 business days.', 'Delivery takes 10–20 business days.'), 'same range')
    mustPass(run('Standard delivery takes 7 to 12 business days.', 'Canada standard: 7-12 business days.'), 'to-range')
    mustPass(run('It takes 1-2 days.', 'ETA: 1-2 days'), 'range with a lone 1')
  })

  it('matching units ground, glued or spaced', () => {
    mustPass(run('Latency p99 was 412 ms.', 'p99 latency: 412ms'), 'ms glued')
    mustPass(run('Store at 4 °C.', 'Storage: 4°C'), 'degrees')
    mustPass(run('Rates rose 25 bps.', 'Rates rose 25 basis points.'), 'bps forms')
  })

  it('plain nouns stay advisory (unit_unverified), a context number without a unit too', () => {
    const r = run('We have 47 customers.', 'Signups: 47 clients.')
    assert.equal(r.level, 'GROUNDED')
    assert.ok(r.hallucinationSignals.some(s => s.kind === 'unit_unverified'))
    const t = run('The job ran for 38 seconds.', '{"elapsed": 38}')
    assert.equal(t.level, 'GROUNDED')
    assert.ok(t.hallucinationSignals.some(s => s.kind === 'unit_unverified'))
  })
})

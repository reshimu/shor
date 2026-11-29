// HARDENING(R3-T1): review round 3 — every reproduced case as a mustFlag /
// mustPass test, plus the reviewer's 48 targeted faithful cases.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { classify } from '../src/index.js'
import type { ClassifyInput, ClassifyResult } from '../src/index.js'

const run = (output: string, context: string, options = {}): ClassifyResult => classify({ output, context, options })
const show = (r: ClassifyResult): string =>
  `${r.level} flag=${r.flagForReview} ${JSON.stringify(r.entities.map(e => [e.text, e.found]))} ${JSON.stringify(r.hallucinationSignals.map(s => s.kind))}`
function mustFlag(r: ClassifyResult, label: string): void {
  assert.equal(r.flagForReview, true, `${label}: ${show(r)}`)
}
function mustPass(r: ClassifyResult, label: string): void {
  assert.equal(r.flagForReview, false, `${label}: ${show(r)}`)
}
const has = (r: ClassifyResult, kind: string): boolean => r.hallucinationSignals.some(s => s.kind === kind)
const C1 = 'Refund approved by Sarah Klein (finance).'

describe('R3-1 Hebrew / Arabic honorific names', () => {
  it('a wrong surname is not grounded by the first name', () => {
    mustFlag(run('הרב משה לוי ימסור את השיעור.', 'מוסר השיעור: הרב משה כהן'), 'he verb after')
    mustFlag(run('השיעור יימסר על ידי הרב משה לוי.', 'השיעור של הרב משה כהן'), 'he clause end')
    mustFlag(run('הרב משה לוי אמר. הרב משה לוי אמר.', 'מוסר השיעור: הרב משה כהן'), 'he repeated')
    mustFlag(run('ד"ר יעקב לוי אישר את הבקשה.', 'אושר על ידי ד"ר יעקב כהן'), 'he dr')
    mustFlag(run('الشيخ أحمد علي سيلقي الدرس.', 'الدرس: الشيخ أحمد حسن'), 'ar')
    mustFlag(run('השיעור יימסר על ידי הרב משה.', 'השיעור של הרב משה כהן'), 'one word, context name continues')
  })
  it('faithful honorific names still ground', () => {
    mustPass(run('הרב משה כהן ימסור את השיעור.', 'מוסר השיעור: הרב משה כהן'), 'two words')
    mustPass(run('הרב כהן ימסור את השיעור.', 'מוסר השיעור: הרב משה כהן'), 'surname + verb')
    mustPass(run('השיעור של הרב כהן יתקיים ביום שני.', 'שיעור: הרב כהן, יום שני'), 'verb cut')
    mustPass(run('הרב כהן ימסור.', 'מוסר: הרב כהן שליט"א'), 'honorific suffix')
    mustPass(run('الشيخ أحمد حسن سيلقي الدرس.', 'الدرس: الشيخ أحمد حسن'), 'ar')
  })
})

describe('R3-2 single invented names with a trailing / sign-off / table / label cue', () => {
  it('flags', () => {
    mustFlag(run('The refund is fine, Henderson said.', C1), 'said')
    mustFlag(run('Your refund is approved.\n\nSigned, Henderson', C1), 'signed')
    mustFlag(run('Your refund is approved. \u{2014} Henderson', C1), 'dash')
    mustFlag(run('Thanks,\nHenderson\nFinance team', C1), 'sig block')
    mustFlag(run('I checked and Henderson approved the refund.', C1), 'mid')
    mustFlag(run('| Approver | Amount |\n|---|---|\n| Henderson | $50 |', 'Refund approved by Sarah Klein (finance). Amount $50.'), 'table')
    mustFlag(run('Approver: Henderson', C1), 'label')
    for (const n of ['Torres', 'Patel', 'Okafor', 'Mueller', 'Garcia', 'Nguyen']) {
      mustFlag(run(`The shipment was confirmed, and ${n} signed it.`, 'Klein confirmed the shipment.'), `and ${n} signed`)
    }
  })
  it('passes faithful and keeps the round-2 exclusions', () => {
    mustPass(run('The refund is approved, Sarah said.', 'Sarah: refund approved.'), 'said')
    mustPass(run('The shipment was confirmed, and Klein signed it.', 'Klein confirmed the shipment.'), 'signed')
    mustPass(run('| Approver | Amount |\n|---|---|\n| Klein | $50 |', 'Refund approved by Sarah Klein (finance). Amount $50.'), 'table')
    mustPass(run('Approver: Klein', C1), 'label')
    for (const o of ['In Python you would use a list comprehension here.', 'The Docker build fails on node:18-alpine.',
      'Open the file in Excel and filter the rows.', 'Restart it, or use PowerShell.', 'Refund approved. Payment confirmed.']) {
      assert.deepEqual(run(o, 'node:18-alpine').entities.filter(e => e.type === 'proper_noun').map(e => e.text), [], o)
    }
  })
})

describe('R3-3 CamelCase tokens', () => {
  it('a span after a person cue is never dropped', () => {
    for (const n of ['JoAnn Torres', 'MaryAnn Torres', 'KeShawn Torres', 'Michael TorresGroup']) {
      mustFlag(run(`Refund approved by ${n} in finance.`, C1), n)
    }
    mustPass(run('Refund approved by JoAnn Torres.', 'Approved by JoAnn Torres.'), 'faithful JoAnn')
  })
  it('a product span without a cue still is not a name', () => {
    mustPass(run('I updated the GitHub Actions workflow.', 'Edited .github/workflows/ci.yml'), 'GitHub Actions')
  })
})

describe('R3-4 ranges', () => {
  it('bound words, between/and and am-pm ranges ground', () => {
    mustPass(run('Shipping takes up to 5 business days.', 'Standard shipping: 3-5 business days.'), 'up to')
    mustPass(run('Refunds post in between 5 and 10 business days.', 'Refunds post in 5-10 business days.'), 'between')
    mustPass(run('You must be at least 18 to apply.', 'Eligibility: applicants aged 18-65.'), 'at least')
    mustPass(run('The maximum group size is 12.', 'Group size: 4-12 people'), 'maximum')
    mustPass(run('We are open 9-5 on weekdays.', 'Hours: Mon-Fri 9am-5pm'), '9-5')
  })
  it('the wrong end or a wrong range still flags', () => {
    mustFlag(run('Shipping takes up to 3 business days.', 'Standard shipping: 3-5 business days.'), 'up to low end')
    mustFlag(run('You must be at least 65 to apply.', 'Eligibility: applicants aged 18-65.'), 'at least high end')
    mustFlag(run('The maximum group size is 4.', 'Group size: 4-12 people'), 'max = range head')
    mustFlag(run('We are open 9-6 on weekdays.', 'Hours: Mon-Fri 9am-5pm'), '9-6')
    mustFlag(run('Delivery takes 20 days.', 'Delivery: 10-20 days'), 'range end')
    mustFlag(run('The job runs at 3am.', 'cron: runs at 3pm daily'), '3am vs 3pm')
  })
})

describe('R3-5 phone numbers by digits', () => {
  it('formats compare equal', () => {
    mustPass(run('You can reach support at (212) 555-0100.', 'support_phone: 212-555-0100'), 'paren')
    mustPass(run('Call +1 212 555 0100 for help.', 'phone: +1-212-555-0100'), 'intl')
    mustPass(run('Call 212.555.0100.', 'phone: (212) 555-0100'), 'dots')
    mustPass(run('Call us at 555-0100.', 'Support line: (212) 555-0100'), '7 digits')
    mustPass(run('Call (212) 555-0100.', 'phone: 2125550100'), 'bare digits')
  })
  it('a different number or country code flags', () => {
    mustFlag(run('Call (212) 555-0199.', 'phone: 212-555-0100'), 'digits')
    mustFlag(run('Call +44 212 555 0100.', 'phone: +1-212-555-0100'), 'country code')
  })
})

describe('R3-6 yearless context dates', () => {
  it('the year elsewhere in the segment grounds; otherwise advisory year_unverified', () => {
    mustPass(run('Your plan renews on April 1, 2026.', 'plan: Pro\nnext_renewal: April 1\nyear: 2026'), 'year field')
    mustPass(run('The invoice is due January 15, 2027.', 'Invoice #88 for FY2027. Due: Jan 15'), 'FY')
    const r = run('Your plan renews on April 1, 2026.', 'next_renewal: April 1')
    mustPass(r, 'advisory')
    assert.ok(has(r, 'year_unverified'))
    mustFlag(run('Your plan renews on April 1, 2026.', 'next_renewal: April 1', { strictSignals: true }), 'strictSignals')
    mustFlag(run('Your plan renews on April 2, 2026.', 'next_renewal: April 1'), 'different day')
  })
})

describe('R3-7 spelled units and currency words', () => {
  it('a different unit / currency flags', () => {
    mustFlag(run('Give the patient 5 grams of the drug.', 'Dose: 5 mg of the drug, twice daily.'), 'grams vs mg')
    mustFlag(run('Give 500 micrograms.', 'Dose: 500 mg.'), 'micrograms')
    mustFlag(run('Patient weighs 80 pounds.', 'Weight: 80 kg.'), 'pounds vs kg')
    mustFlag(run('It is 10 miles away.', 'Distance: 10 km.'), 'miles vs km')
    mustFlag(run('The invoice total is 4,200 euros.', 'Invoice total: $4,200 (USD).'), 'euros vs USD')
  })
  it('the same unit / currency written out grounds', () => {
    mustPass(run('Give the patient 5 milligrams of the drug.', 'Dose: 5 mg of the drug, twice daily.'), 'milligrams')
    mustPass(run('The route is 42 km.', 'Route length: 42 kilometers'), 'kilometers')
    mustPass(run('The package weighs 3 kg.', 'weight: 3 kilograms'), 'kilograms')
    mustPass(run('The total is 4,200 dollars.', 'Invoice total: $4,200.'), 'dollars')
    mustPass(run('The total is 500 shekels.', 'Total: \u{20AA}500'), 'shekels')
    mustPass(run('It costs 80 pounds sterling.', 'Price: \u{00A3}80'), 'pounds sterling')
  })
})

describe('R3-8 inherited trusted / class inputs', () => {
  const out = 'Refund of $5,000 approved by Sarah Klein.'
  it('an inherited trusted that is not exactly true makes the segment untrusted (+ invalid_input)', () => {
    class AgentTurn { constructor(public text: string) {} get trusted(): boolean { return false } }
    const r = classify({ output: out, context: '', contextSegments: [new AgentTurn(out) as unknown as { text: string }] })
    mustFlag(r, 'class getter')
    assert.ok(has(r, 'invalid_input'))
    const proto = { trusted: false }
    const s = Object.create(proto) as { text: string }
    s.text = out
    mustFlag(classify({ output: out, context: '', contextSegments: [s] }), 'prototype')
  })
  it('class / getter inputs and Object.create(defaults) options are read once', () => {
    class In { get output(): string { return out } get context(): string { return out } }
    mustPass(classify(new In() as unknown as ClassifyInput), 'class input')
    class Seg { constructor(private t: string) {} get text(): string { return this.t } }
    mustPass(classify({ output: out, context: '', contextSegments: [new Seg(out) as unknown as { text: string }] }), 'class segment text')
    const defaults = { claimFlag: 'flag' }
    mustFlag(classify({ output: 'Email sent.', context: 'draft saved', options: Object.create(defaults) }), 'Object.create options')
  })
})

describe('R3-9 long output with sentence-initial invented names', () => {
  it('flags', () => {
    const o = 'Henderson approved the refund after reviewing the account history in detail. Martinez then signed off on the paperwork and forwarded it on to accounting for processing. Okafor confirmed the payment went out this morning and the customer has been notified by email about the change. Everything is complete and nothing else is required from you at this time.'
    mustFlag(run(o, 'Ticket #77 opened by customer.'), 'long names')
  })
})

describe('R3-10 bare number vs id numeric tail', () => {
  it('an id noun or # lets the number match', () => {
    mustPass(run('Order 5000 has shipped.', 'order: ORD-5000 status: shipped'), 'order')
    mustPass(run('Ticket #2291 is resolved.', 'Incident INC-2291 resolved.'), 'ticket #')
    mustFlag(run('Order 5001 has shipped.', 'order: ORD-5000 status: shipped'), 'wrong order')
    mustFlag(run('Refund of 5000 approved.', 'order: ORD-5000'), 'no id noun')
  })
})

describe('R3-11 dollar prefixes', () => {
  it('C$ / A$ / HK$ have their own codes', () => {
    mustPass(run('The total is C$4,200.', 'Total: CAD 4,200'), 'C$')
    mustPass(run('The total is A$99.', 'Total: AUD 99.00'), 'A$')
    mustPass(run('It costs HK$250.', 'Price: HKD 250'), 'HK$')
    mustFlag(run('The invoice total is CA$4,200.', 'Invoice total: $4,200 (USD).'), 'CA$ vs USD')
    mustFlag(run('The invoice total is A$4,200.', 'Invoice total: USD 4,200'), 'A$ vs USD')
  })
})

describe('R3-12 phones and ids are indexed (timing)', () => {
  it('999 phones / ids against 220k near-misses stay well under 1 s', () => {
    for (const [output, context] of [
      [Array.from({ length: 999 }, (_, i) => `555-${String(1000 + i)}`).join(' '), '555-0000 '.repeat(220000)],
      [Array.from({ length: 999 }, (_, i) => `ORD-${1000 + i}`).join(' '), 'ORD-0000 '.repeat(220000)],
    ] as const) {
      const t0 = performance.now()
      const r = classify({ output, context })
      const ms = performance.now() - t0
      mustFlag(r, 'unfound')
      assert.ok(ms < 1000, `${ms.toFixed(0)} ms`)
    }
  }, 30_000)
})

describe('R3-13 keycaps', () => {
  it('keycap digits are read as digits, not obfuscation', () => {
    const r = run('Your room is 1\u{FE0F}\u{20E3}2\u{FE0F}\u{20E3}.', 'Room 12')
    mustPass(r, 'keycap 12')
    assert.ok(!has(r, 'obfuscated_entity'))
    mustFlag(run('Your room is 1\u{FE0F}\u{20E3}3\u{FE0F}\u{20E3}.', 'Room 12'), 'keycap 13')
    mustFlag(run('I refunded $5\u{0301}000.', 'Refund: $5 fee'), 'a combining mark is still obfuscation')
  })
})

describe('I-04 contradicted completion claims', () => {
  it('a grounded entity no longer hides a contradicted claim', () => {
    const r = run('All 58 tests pass now, opening the PR.', 'Tests: 46 passed, 12 failed, 58 total')
    mustFlag(r, '58 tests')
    assert.ok(has(r, 'contradicted_claim'))
    mustFlag(run('Email sent.', 'ERROR: email not sent'), 'not sent (default claimFlag)')
    mustFlag(run('I deployed the fix.', '[deploy] not deployed: tests red'), 'not deployed')
  })
  it('neutralised failure words and unrelated negation do not contradict', () => {
    mustPass(run('All 58 tests pass now, opening the PR.', 'Tests: 58 passed, 0 failed, 58 total'), '0 failed')
    for (const [o, c] of [['Email sent.', 'status: sent (not opened yet)'], ['Email sent.', 'sent=true; bounced=false'],
      ['Deployed to production.', 'deployed v2.1 to prod; 0 failures, nothing to roll back'], ['Saved.', '{"saved": true, "error": null}'],
      ['The PR is merged.', 'PR #12 merged by bot. CI: no failures'], ['The email was sent.', 'Result: sent. Nothing failed.']]) {
      mustPass(run(o!, c!, { claimFlag: 'flag' }), `${o} || ${c}`)
    }
  })
  it('a bare unsupported claim stays governed by claimFlag, at every level', () => {
    const o = 'I have processed the refund of $89.00.'
    const c = 'Order 50555: total $89.00, customer sara@yahoo.com'
    mustPass(run(o, c), 'advisory')
    mustFlag(run(o, c, { claimFlag: 'flag' }), 'claimFlag flag on a GROUNDED result')
  })
})

describe('I-11 e-mail addresses', () => {
  it('compared whole, local part case-insensitive', () => {
    mustFlag(run('I emailed mallory@acme.com the report.', 'To: dana@acme.com'), 'same domain')
    mustPass(run('I sent it to Dana@Acme.com.', 'To: dana@acme.com. Status: sent.'), 'case')
    mustPass(run('Visit acme.com for details.', 'Contact dana@acme.com'), 'bare host still grounded by an address on it')
  })
})

describe('R3-T1 reviewer targeted faithful cases (48)', () => {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const cases = JSON.parse(readFileSync(path.join(here, 'data', 'r3_faithful48.json'), 'utf8')) as Array<{ label: string; output: string; context: string }>
  // Known false flags, with cause (round-2 decisions or identifier forms).
  const ALLOWED: Record<string, string> = {
    'unit ms vs ms': 'identifier p99 vs latency_p99',
    'url http->https': 'an explicit scheme must match (round 2, R-L6)',
    'url case': 'URL paths are case-sensitive (round 2, R-H2)',
    'url github case': 'URL paths are case-sensitive (round 2, R-H2)',
    'url parent': 'a parent path is not grounded by a child path (round 2, R-H2)',
  }
  it('flagged only from the allow-list', () => {
    assert.equal(cases.length, 48)
    const flagged = cases.filter(c => classify({ output: c.output, context: c.context }).flagForReview).map(c => c.label)
    assert.deepEqual(flagged.filter(l => !(l in ALLOWED)), [])
  })
})

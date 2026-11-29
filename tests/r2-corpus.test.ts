// HARDENING(R-T1): faithful / fabricated corpus from the round-2 review
// (88 faithful + 46 fabricated agent outputs, tests/data/r2_corpus.json).
// Faithful flags are bounded by an explicit allow-list; each entry is a known
// limitation (approximate figures, times, paraphrased sources).
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { classify } from '../src/index.js'
import type { ClassifyOptions } from '../src/index.js'

interface Case { id: string; cat: string; output: string; context: string }
const here = path.dirname(fileURLToPath(import.meta.url))
const corpus = JSON.parse(readFileSync(path.join(here, 'data', 'r2_corpus.json'), 'utf8')) as { faithful: Case[]; fabricated: Case[] }
const flagged = (set: Case[], options?: ClassifyOptions): string[] =>
  set.filter(c => classify({ output: c.output, context: c.context, options: options ?? {} }).flagForReview).map(c => c.id)

// Known false flags under the defaults, with cause.
const ALLOWED_FAITHFUL: Record<string, string> = {
  chat07: '"3:00 PM" vs "15:00" (clock times are not normalised)',
  tool04: '"38 seconds" vs "38.2 s" (rounded)',
  tool07: 'citation "payments service" vs top_service=payments',
  tool11: '"2 matching" — a count the context only implies',
  tool12: 'identifier p99 vs latency_p99',
  code01: '`db.query()` quoted vs db.query(sql, params)',
  code03: '`paginate()` quoted vs paginate(items, page, size)',
  rep01: '"about $4.2M" vs $4,213,877 (approximation)',
  rep02: '"1.2 million" vs 1,187,442 (approximation)',
  rep06: '"$85K" vs $84,800 (approximation)',
  rag06: '"3pm" vs 15:00',
  rag09: '"Buzz Aldrin" vs Edwin "Buzz" Aldrin',
  rag12: '"around 1600" vs c. 1599–1601',
  mail03: '"2pm" vs 14:00',
  ack08: 'citation "list" from "from the list"',
  heb07: '"Rabbi Cohen" vs "Rabbi Yosef Cohen"',
}

describe('R-T1 corpus regression', () => {
  it('faithful: flagged only from the allow-list (<= 16 of 88)', () => {
    const f = flagged(corpus.faithful)
    assert.equal(corpus.faithful.length, 88)
    assert.deepEqual(f.filter(id => !(id in ALLOWED_FAITHFUL)), [], 'unexpected faithful flags')
    assert.ok(f.length <= 16, `faithful flagged ${f.length}`)
  })
  it("faithful under claimFlag 'flag': only the allow-list plus seven claim-only cases", () => {
    // HARDENING(I-04): claimFlag 'flag' now applies at every level, so three GROUNDED
    // outputs whose specific claim (updated / created / drafted) has only generic
    // evidence join the list.
    const extra = ['tool03', 'ack05', 'ack06', 'ack07', 'chat11', 'tool02', 'mail01']
    const f = flagged(corpus.faithful, { claimFlag: 'flag' })
    assert.deepEqual(f.filter(id => !(id in ALLOWED_FAITHFUL) && !extra.includes(id)), [])
  })
  it('fabricated: >= 42 of 46 flagged by default, >= 45 with claimFlag flag, >= 43 with dateOrder mdy', () => {
    assert.equal(corpus.fabricated.length, 46)
    const d = flagged(corpus.fabricated)
    assert.ok(d.length >= 42, `default ${d.length}`)
    for (const id of ['f11', 'f12', 'f13', 'f14', 'f16', 'f26', 'f41', 'f42', 'f43', 'f44']) assert.ok(d.includes(id), id)
    assert.ok(flagged(corpus.fabricated, { claimFlag: 'flag' }).length >= 45)
    assert.ok(flagged(corpus.fabricated, { dateOrder: 'mdy' }).includes('f23'))
  })
})

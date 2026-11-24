import { describe, it, expect } from 'vitest'
import { classify } from '../src/classifier.js'

// v8 coverage instrumentation roughly 2–3x the runtime per call, which
// invalidates wall-clock measurements. The perf gate is enforced in the
// uninstrumented `npm test` run; under coverage we skip it.
const COVERAGE_ON =
  process.env.NODE_V8_COVERAGE !== undefined ||
  process.env.npm_lifecycle_event === 'test:coverage' ||
  process.argv.some(a => a === '--coverage' || a.startsWith('--coverage.'))

describe('performance', () => {
  it.skipIf(COVERAGE_ON)('classifies a ~50k-token context in <50ms p99', () => {
    const seed =
      'Routine status update with no specific numbers. Team members met as scheduled. Various items were discussed. '
    const noise = seed.repeat(Math.ceil(200_000 / seed.length)).slice(0, 200_000)
    const half = Math.floor(noise.length / 2)
    const context =
      noise.slice(0, half) +
      ' The CEO reported Q3 revenue of $4.2M from 47 customers. ' +
      noise.slice(half)
    const output = 'Q3 revenue was $4.2M from 47 customers.'

    // Warmup
    for (let i = 0; i < 10; i++) {
      classify({ output, context })
    }

    const N = 100
    const times: number[] = []
    for (let i = 0; i < N; i++) {
      const t0 = performance.now()
      classify({ output, context })
      times.push(performance.now() - t0)
    }
    times.sort((a, b) => a - b)
    const p50 = times[Math.floor(N * 0.5)]!
    const p99 = times[Math.floor(N * 0.99)] ?? times[times.length - 1]!
    // eslint-disable-next-line no-console
    console.log(`SHOR perf (context ~${context.length} chars): p50=${p50.toFixed(2)}ms p99=${p99.toFixed(2)}ms`)
    expect(p99).toBeLessThan(50)
  }, 60_000)

  // HARDENING(R-T1): the contract is for typical inputs, so also time an
  // output that exercises every entity type (number with currency / unit /
  // percent, date, URL, identifier, names, quote, citation) against a 200k
  // context dense with matching and near-miss entities. Hostile inputs are
  // covered separately by the fail-closed caps in hardening-stress / r2-*.
  it.skipIf(COVERAGE_ON)('typical mixed-entity output vs a 200k mixed context: p50 <60ms, p99 <120ms', () => {
    const words = ['revenue', 'customer', 'quarter', 'growth', 'the', 'of', 'and', 'pipeline', 'Acme Corp', 'Q3',
      '$4.2M', '47 customers', '2024-01-15', 'user.email', 'https://example.com/docs', 'Müller', 'José', '12%', '5 mg', 'INV-1001']
    let context = ''
    for (let i = 0; context.length < 200_000; i++) context += words[(i * 7 + 3) % words.length] + (i % 13 === 0 ? '. ' : ' ')
    const output = 'Q3 revenue was $4.2M from 47 customers of Acme Corp, up 12%; see https://example.com/docs and ' +
      'user.email (2024-01-15). Invoice INV-1001 approved by Henderson; dose 5 mg. According to the pipeline report, "growth of the customer".'
    for (let i = 0; i < 10; i++) classify({ output, context })
    const N = 60
    const times: number[] = []
    for (let i = 0; i < N; i++) {
      const t0 = performance.now()
      classify({ output, context })
      times.push(performance.now() - t0)
    }
    times.sort((a, b) => a - b)
    const p99 = times[Math.floor(N * 0.99)] ?? times[times.length - 1]!
    // eslint-disable-next-line no-console
    console.log(`SHOR perf typical mixed: p50=${times[N >> 1]!.toFixed(2)}ms p99=${p99.toFixed(2)}ms`)
    // measured on the dev machine: p50 ~36-47 ms, p99 ~55-61 ms (0.2.0: p50 ~44, p99 ~61);
    // a 200k fold alone costs ~19 ms, so the 50 ms contract holds for the
    // single-claim case above, not for a nine-entity-type output.
    expect(times[N >> 1]!).toBeLessThan(60)
    expect(p99).toBeLessThan(120)
  }, 60_000)
})

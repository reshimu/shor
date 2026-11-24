// Child process used by the DoS tests in hardening-stress.test.ts: runs the
// named 200 KB hostile cases against src/ and prints one JSON line per case
// with the elapsed milliseconds. The parent kills it on timeout, so a
// catastrophic-backtracking regression shows up as a failure, not a hang.
// Run with: node --import tsx tests/helpers/timed-child.ts <case>...
import { classify } from '../../src/index.js'

const N = 200000
const gens: Record<string, (n: number) => string> = {
  digits: n => '7'.repeat(n),
  dashA: n => 'a-'.repeat(n / 2),
  dotA: n => 'a.'.repeat(n / 2),
  parenA: n => 'a('.repeat(n / 2),
  interp: n => '${'.repeat(n / 2),
  bracket: n => 'a['.repeat(n / 2),
  dollar: n => '$1'.repeat(n / 2),
  pct: n => '1%'.repeat(n / 2),
  commaNums: n => '1' + ',234'.repeat(n / 4 - 1),
  quotes: n => '" '.repeat(n / 2),
  manynums: n => Array.from({ length: n / 6 }, (_, i) => String(10000 + i)).join(' '),
  manydur: n => '3 days '.repeat(Math.floor(n / 7)),
  propernouns: n => 'Zed Bob '.repeat(n / 8),
  bareDomains: n => 'a.com '.repeat(Math.floor(n / 6)),
}

for (const name of process.argv.slice(2)) {
  const gen = gens[name]
  if (gen === undefined) throw new Error(`unknown case ${name}`)
  const s = gen(N)
  const t0 = performance.now()
  const r = classify({ output: s, context: 'some context 47' })
  console.log(JSON.stringify({ name, len: s.length, ms: Math.round(performance.now() - t0), level: r.level, flag: r.flagForReview }))
}

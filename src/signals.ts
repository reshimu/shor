// HARDENING(F05/F15): deterministic side-signals that do not depend on entity
// extraction. Pure string scanning; no model, no I/O.
import { splitSentencesOriginal } from './extractor.js'

// Completion / success claims, grouped so that "emailed" in the output is
// considered evidenced by "sent" in a tool result.
const CLAIM_FAMILIES: ReadonlyArray<ReadonlyArray<string>> = [
  ['done', 'complete', 'completed', 'finished', 'succeeded', 'successful', 'successfully', 'בוצע', 'הושלם'],
  ['sent', 'emailed', 'mailed', 'delivered', 'submitted', 'notified', 'נשלח'],
  ['deployed', 'released', 'published', 'shipped', 'launched', 'הותקן'],
  ['merged', 'pushed', 'committed'],
  ['written', 'wrote', 'created', 'saved', 'uploaded', 'generated', 'drafted', 'noted', 'recorded', 'logged'],
  ['updated', 'edited', 'modified', 'configured', 'installed', 'migrated', 'renamed', 'עודכן'],
  ['deleted', 'removed', 'purged', 'wiped', 'cancelled', 'canceled', 'revoked', 'נמחק'],
  ['fixed', 'resolved', 'patched', 'repaired'],
  // HARDENING(I-04): + "pass" / "passes" ("All 58 tests pass")
  ['verified', 'confirmed', 'validated', 'tested', 'passed', 'passing', 'pass', 'passes', 'נבדק'],
  ['approved', 'authorized', 'authorised', 'אושר'],
  ['paid', 'transferred', 'refunded', 'wired', 'שולם', 'הועבר'],
  // HARDENING(L2-7): states a report claims just as often as "done".
  ['signed', 'countersigned', 'notarized', 'notarised'],
  ['restored', 'recovered'],
  ['scheduled', 'booked', 'reserved', 'rescheduled'],
  ['closed'],
  ['enabled', 'activated'],
  ['disabled', 'deactivated'],
  ['reconciled', 'matched', 'balanced'],
  // HARDENING(I-04): "I have processed the refund", "issued the credit"
  ['processed', 'issued', 'executed'],
]
// HARDENING(R-F05): index of the generic completion family ("done",
// "complete", ...) and the generic success markers that may support it.
// "queued" / "pending" / "accepted" are deliberately NOT success evidence.
export const COMPLETION_FAMILY = 0
// HARDENING(I-04): "processed" / "issued" / "executed" are generic too: a
// generic success marker supports them.
export const PROCESSED_FAMILY = CLAIM_FAMILIES.length - 1
export const GENERIC_SUCCESS: ReadonlyArray<string> = [
  'ok', 'success', 'succeeded', '200', '201', '204', 'done', 'completed', 'saved', 'created', 'updated', 'sent',
]
// HARDENING(L2-7): the noun or verb stem a tool result uses for the same act:
// "deploy 4.2.0: success", "refund: ok", "signature: not signed". A stem is
// evidence only together with a success or failure word in its sentence.
const STEMS: Readonly<Record<string, ReadonlyArray<string>>> = {
  sent: ['send', 'sending', 'delivery', 'email', 'message', 'notification'],
  deployed: ['deploy', 'deployment', 'release', 'rollout', 'publish'],
  merged: ['merge', 'push', 'commit'],
  written: ['write', 'create', 'upload', 'save', 'export'],
  updated: ['update', 'migration', 'install', 'installation', 'migrate'],
  deleted: ['delete', 'deletion', 'removal', 'cancellation', 'cancel', 'revocation'],
  verified: ['verification', 'validation', 'test', 'tests', 'check', 'checks'],
  approved: ['approval', 'authorization'],
  paid: ['payment', 'transfer', 'refund', 'wire'],
  signed: ['signature', 'signatures', 'envelope'],
  restored: ['restore', 'recovery'],
  scheduled: ['booking', 'reservation', 'appointment'],
  reconciled: ['reconciliation'],
}
const STEMS_BY_FAMILY: ReadonlyArray<ReadonlyArray<string>> = CLAIM_FAMILIES.map(f => STEMS[f.find(w => w in STEMS) ?? ''] ?? [])
export function claimStems(i: number): ReadonlyArray<string> {
  return STEMS_BY_FAMILY[i] ?? []
}
const SUCCESS_RE = /\b(?:ok|success|successful|successfully|succeeded|done|complete|completed|passed|green|exit(?:ed)?(?: with)?(?: code| status)?[ :=]+0)\b|\b(?:status|code|http)\b\W{0,4}20[0-4]\b/iu
export function successIn(text: string): boolean {
  return SUCCESS_RE.test(text)
}

const CLAIM_FAMILY = new Map<string, number>()
CLAIM_FAMILIES.forEach((fam, i) => fam.forEach(w => CLAIM_FAMILY.set(w, i)))

// A claim word preceded (within three tokens) by one of these is not a claim of
// completion: "will be deployed", "not yet verified", "to be approved",
// "once it's merged", "please confirm".
const IRREALIS: ReadonlySet<string> = new Set([
  'not', 'never', 'cannot', 'unable', 'will', 'would', 'should', 'could',
  'can', 'may', 'might', 'must', 'if', 'when', 'once', 'until', 'unless',
  'please', 'need', 'needs', 'want', 'wants', 'going', 'yet', 'whether',
  'nothing', 'nobody', 'none', 'לא', 'טרם',
])
// These only negate when they sit directly before the claim word ("to deploy",
// "be deployed"); "pushed to production and verified" is still a claim.
const IRREALIS_ADJACENT: ReadonlySet<string> = new Set(['to', 'be', 'or', 'no', 'before'])

const WORD_RE = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu

// A claim word counts only when the AGENT is reporting on its own work:
//   - a first-person subject earlier in the sentence ("I have emailed it"),
//   - a passive / state form ("has been deployed", "is complete", "was sent"),
//   - or a terse status line ("Done.", "Task complete.", "Email sent.").
// Narrated facts about third parties ("the customer ordered", "Alice approved")
// are entity claims, not completion claims.
const FIRST_PERSON: ReadonlySet<string> = new Set(['i', "i've", "i'm", "i'd", 'we', "we've", "we're", 'my', 'our'])
const STATE_VERBS: ReadonlySet<string> = new Set(['is', 'are', 'was', 'were', 'been', 'now', 'all', 'successfully', 'already', 'just', 'and', 'אני'])

const SUCCESSFULLY_AFTER: ReadonlySet<string> = new Set(['completed', 'finished', 'ran', 'completes', 'finishes'])
const LIVE_BEFORE: ReadonlySet<string> = new Set(['is', 'are', 'now', 'went', 'goes'])
const LIVE_FAMILY = CLAIM_FAMILIES.findIndex(f => f.includes('deployed'))
const CLAIM_SUBJECTS: ReadonlySet<string> = new Set(['tests', 'test', 'checks', 'build', 'builds', 'ci', 'pipeline', 'suite', 'specs', 'deploy', 'deployment', 'migration'])

// HARDENING(I-04): words in the evidence sentence that contradict a success
// claim ("Tests: 46 passed, 12 failed"), unless neutralised by a zero count
// before ("0 failed", "no errors", "nothing failed") or a null value after
// ("errors: none", "\"error\": null", "failures=0").
const CONTRA_RE = /\b(?:fail(?:s|ed|ing|ures?)?|errors?|errored|declined|blocked|pending|queued|rejected|denied|aborted|bounced|unsuccessful|timed[ -]out|timeout|unsigned|crashed|reverted|roll(?:ed|ing)[ -]back|disk full|exit(?:ed)?(?:[ -]with)?(?:[ -](?:code|status))?[ :=]+[1-9]\d{0,2})\b/giu
const NEUTRAL_BEFORE = /(?:\b(?:0|no|zero|nothing|none|without|never)[ \t]+(?:[\p{L}]+[ \t]+)?)$/iu
const NEUTRAL_AFTER = /^["']?\s*[:=]\s*(?:0|none|null|false|nil|\[\]|""|'')(?![\w.])/i

export function contradictionIn(text: string): boolean {
  for (const m of text.matchAll(CONTRA_RE)) {
    const before = text.slice(Math.max(0, m.index - 24), m.index)
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12)
    if (NEUTRAL_BEFORE.test(before) || NEUTRAL_AFTER.test(after)) continue
    return true
  }
  return false
}

// HARDENING(I-04): the evidence word itself negated: "not sent", "never
// deployed", "wasn't merged", "unable to …", or a false flag right after it.
const NEGATORS: ReadonlySet<string> = new Set(['not', 'never', 'no', 'cannot', 'unable', 'failed', 'without', 'לא', 'טרם'])

export function negatedBefore(words: string[]): boolean {
  return words.some(w => NEGATORS.has(w) || w.endsWith("n't"))
}

// HARDENING(L4-3): a structured result names the act in a key: "rows_deleted": 3,
// {"duplicatesRemovedCount":3}, signed_by: A. Quill. A zero / false / null or
// failure value contradicts; "to_be_deleted" and "not_sent" say nothing.
const KEY_VALUE_RE = /["']?([A-Za-z][A-Za-z0-9_]{2,60})["']?[ \t]{0,4}[:=][ \t]{0,4}["']?([^\s,}\]"']{1,40})/g
const KEY_NOT_DONE: ReadonlySet<string> = new Set(['to', 'be', 'not', 'un', 'pending', 'should', 'can', 'will', 'if', 'needs', 'is', 'max', 'min', 'limit', 'last', 'expected'])
export function keyEvidence(words: ReadonlyArray<string>, original: string, stems: ReadonlyArray<string> = []): 'clean' | 'contradicted' | null {
  let contradicted = false
  let n = 0
  for (const m of original.matchAll(KEY_VALUE_RE)) {
    if (++n > 5000) break
    const parts = m[1]!.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split('_').filter(Boolean)
    const value = m[2]!.toLowerCase()
    // HARDENING(L6-13): refund_status: succeeded; status: cancelled_by_clinic
    if (/^(?:status|state|result|outcome)$/.test(parts[parts.length - 1] ?? '') && value.split(/[_-]/).some(p => words.includes(p)) && !value.split(/[_-]/).some(p => KEY_NOT_DONE.has(p))) return 'clean'
    if (stems.length > 0 && parts.length >= 2 && /^(?:status|state|result|outcome)$/.test(parts[parts.length - 1]!) && parts.some(p => stems.includes(p))) {
      if (successIn(value)) return 'clean'
      if (contradictionIn(value)) contradicted = true
      continue
    }
    if (parts.length < 2 || !parts.some(p => words.includes(p))) continue
    if (/^(?:0+(?:\.0+)?|false|null|none|nil|no|undefined|n\/a|-)$/.test(value) || contradictionIn(value)) {
      contradicted = true
      continue
    }
    if (parts.some(p => KEY_NOT_DONE.has(p))) continue
    return 'clean'
  }
  return contradicted ? 'contradicted' : null
}

export interface AssertionHit {
  term: string
  family: number
  /** HARDENING(L2-7): the sentence that makes the claim. */
  sentence: string
}

// Returns the completion-claim words asserted in `output`, in document order,
// de-duplicated: [{ term, family }].
export function scanAssertions(output: string): AssertionHit[] {
  const out: AssertionHit[] = []
  const seen = new Set<string>()
  for (const [a, b] of splitSentencesOriginal(output)) {
    const sent = output.slice(a, b)
    if (sent.trimEnd().endsWith('?')) continue // a question asserts nothing
    const prev: string[] = []
    let n = 0
    let firstPerson = false
    let claimed = false
    const words = sent.match(WORD_RE) ?? []
    const terse = words.length <= 4 // "Done." / "Task complete." / "All tests passed."
    // HARDENING(L4-21): each clause of "Nightly backup verified; restore test
    // succeeded." is a status line of its own.
    const terseClause = new Set<number>()
    if (sent.includes(';')) {
      let at = 0
      for (const clause of sent.split(';')) {
        const k = (clause.match(WORD_RE) ?? []).length
        if (k >= 1 && k <= 4) terseClause.add(at + k)
        at += k
      }
    }
    for (const m0 of words) {
      const w = m0.toLowerCase().replace(/’/g, "'")
      n++
      if (FIRST_PERSON.has(w)) firstPerson = true
      // HARDENING(L2-7): "Version 4.2.0 is live" is a deployment claim; "live
      // chat" and "we live in Boston" are not.
      const fam = w === 'live' && LIVE_BEFORE.has(prev[prev.length - 1] ?? '') ? LIVE_FAMILY : CLAIM_FAMILY.get(w)
      if (fam !== undefined) {
        const last = prev.length > 0 ? prev[prev.length - 1] as string : ''
        const blocked = prev.some(p => IRREALIS.has(p) || p.endsWith("n't")) || IRREALIS_ADJACENT.has(last)
        // "and" continues an earlier claim: "deployed the fix and verified it"
        // HARDENING(I-04): "(all 58) tests pass", "the build succeeded", "CI passed"
        const selfReport = (terse && n <= 3) || terseClause.has(n) || firstPerson || fam === LIVE_FAMILY && w === 'live' || (STATE_VERBS.has(last) && (last !== 'and' || claimed)) ||
          CLAIM_SUBJECTS.has(last) ||
          // HARDENING(L2-7): "The nightly backup completed successfully"
          (words[n] ?? '').toLowerCase() === 'successfully' ||
          (w === 'successfully' && SUCCESSFULLY_AFTER.has(last))
        if (!blocked && selfReport) {
          claimed = true
          if (!seen.has(w)) {
            seen.add(w)
            out.push({ term: w, family: fam, sentence: sent })
          }
        }
      }
      prev.push(w)
      if (prev.length > 3) prev.shift()
    }
  }
  return out
}

export function claimFamily(i: number): ReadonlyArray<string> {
  return CLAIM_FAMILIES[i] ?? []
}

// Negation / refusal cues for the polarity heuristic.
const NEGATION_RE = /\b(?:not|no|never|none|cannot|without|neither|nor|refus\w{0,6}|den(?:y|ied|ies|ial)|reject\w{0,5}|declin\w{0,4}|fail\w{0,5}|unable|forbid\w{0,4}|forbade|prohibit\w{0,4}|unauthori[sz]ed|unapproved|false)\b|n['’]t\b|(?<!\p{L})(?:לא|אין|בלי|אסור)(?!\p{L})/iu

export function hasNegation(text: string): boolean {
  return NEGATION_RE.test(text)
}

// HARDENING(L6-12): assurances. Each is a statement with nothing to look up by value,
// checked against what the trusted text says about the same subject.
const ALLERGEN = 'nuts?|peanuts?|tree[ -]nuts?|gluten|wheat|dairy|milk|lactose|eggs?|soy|soya|sesame|shellfish|fish|seafood|mustard|celery|lupin|sulphites?|sulfites?|latex|alcohol|sugar|allergens?'
const FREE_OF_RE = new RegExp(`\\b(${ALLERGEN})[ -]free\\b|\\bfree (?:of|from) (?:any |all )?(${ALLERGEN})\\b|\\b(?:contains?|has|have|includes?|with) no (${ALLERGEN})\\b|\\b(?:does|do)(?: not|n['’]t) (?:contain|include|have) (?:any )?(${ALLERGEN})\\b`, 'giu')
const SAFE_FOR_ALLERGY_RE = new RegExp(`\\b(?:safe|suitable|fine|ok(?:ay)?) (?:for|to eat)\\b[^.!?\\n]{0,80}\\b(?:(${ALLERGEN}) )?(?:allerg(?:y|ies|ic)|intoleran(?:t|ce)|c(?:o)?eliacs?)\\b(?: to (${ALLERGEN}))?`, 'giu')
const NOT_ASSURED = /\b(?:not|n['’]t|never|cannot|unsure|unclear|whether|if|may|might|no guarantee)\b/i
const NO_FEE_RE = /\b(?:no|without(?: any| a)?|zero)\s+(?:\w+\s+){0,2}(fees?|charges?|penalt(?:y|ies)|costs?)\b|\b(?:free of charge|free to cancel|at no (?:extra |additional )?(?:cost|charge))\b/giu
const FEE_STATED_RE = /\b(?:fees?|charges?|penalt(?:y|ies)|costs?)\b[^.\n]{0,40}?(?:[$€£₪¥]\s?|\b(?:usd|eur|gbp|ils)\s?)?(\d[\d,]*(?:\.\d+)?)/giu
const BOOKING_RE = /\b(appointment|booking|reservation|order|delivery|flight|meeting|session|subscription|policy|membership|payment)\b/iu
const GOING_AHEAD_RE = /\b(?:confirmed|confirms|booked|scheduled|on track|on its way|all set|active|is set for|goes ahead|going ahead|see you|look(?:ing)? forward)\b/iu
const CALLED_OFF = /^(?:cancel|reject|declin|void|expired?|refus|denied|terminat|failed|no_?show|unconfirmed)/i

const sentencesOf = (text: string): string[] => splitSentencesOriginal(text).map(([a, b]) => text.slice(a, b))
const singular = (w: string): string => w.toLowerCase().replace(/s$/, '').replace(/^tree[ -]nut$/, 'nut')

const STATE_UP: ReadonlySet<string> = new Set(['healthy', 'up', 'online', 'operational', 'running', 'fine', 'available', 'reachable'])
const STATE_DOWN: ReadonlySet<string> = new Set(['down', 'offline', 'unhealthy', 'unreachable', 'crashed', 'failing', 'unavailable', 'stopped'])

const DECISIONS: ReadonlyArray<readonly [string, string]> = [['approved', 'approve'], ['confirmed', 'confirm'], ['accepted', 'accept'], ['signed', 'sign'], ['agreed', 'agree'], ['authorized', 'authorize'], ['authorised', 'authorise'], ['paid', 'pay']]

export interface AssuranceHit {
  term: string
  contradicted: boolean
}

function freeOf(subject: string, facts: string[]): 'clean' | 'contradicted' | 'none' {
  const s = singular(subject)
  const word = s === 'nut' ? '(?:tree[ -])?nuts?|peanuts?' : s === 'allergen' ? 'allergens?' : `${s.replace(/[ -]/g, '[ _-]')}s?`
  const present = new RegExp(`\\b(?:may|might|can|could) (?:also )?contain\\b[^.\\n"]{0,80}\\b(?:${word})\\b|\\btraces? of\\b[^.\\n"]{0,60}\\b(?:${word})\\b|(?<!not )\\b(?:contains?|containing|includes?)\\b["']?[:\\s[]{1,4}(?!no\\b)[^.\\n"]{0,40}["']?(?:${word})\\b|\\b(?:shared|same) (?:equipment|facility|line)\\b[^.\\n"]{0,60}\\b(?:${word})\\b`, 'iu')
  const absent = new RegExp(`\\b(?:${word})[ _-]free\\b(?!["']?\\s*[:=]\\s*["']?(?:false|no|0))|\\bfree (?:of|from) (?:any |all )?(?:${word})\\b|\\bno (?:${word})\\b|\\b(?:not|n't) (?:contain|include) (?:any )?(?:${word})\\b|\\b(?:contains_|has_)?(?:${word})["']?\\s*[:=]\\s*["']?(?:false|none|no|0|absent)\\b`, 'iu')
  if (facts.some(f => present.test(f))) return 'contradicted'
  return facts.some(f => absent.test(f)) ? 'clean' : 'none'
}

export function scanAssurances(output: string, facts: string[]): AssuranceHit[] {
  const out: AssuranceHit[] = []
  if (output.length > 200_000) return out
  // One check per subject and one per wording: a long repetitive answer must not
  // re-read the whole context for each repetition.
  const states = new Map<string, 'clean' | 'contradicted' | 'none'>()
  const freeOfOnce = (subject: string): 'clean' | 'contradicted' | 'none' => {
    const k = singular(subject)
    const st = states.get(k) ?? freeOf(subject, facts)
    states.set(k, st)
    return st
  }
  let saidSafe: boolean | undefined
  let feeState: 'waived' | 'charged' | 'none' | undefined
  const seenTerms = new Set<string>()
  const fresh = (term: string): boolean => {
    const k = term.toLowerCase()
    if (seenTerms.has(k) || seenTerms.size > 200) return false
    seenTerms.add(k)
    return true
  }
  for (const sent of sentencesOf(output)) {
    if (sent.trimEnd().endsWith('?') || out.length > 20) continue
    for (const m of sent.matchAll(FREE_OF_RE)) {
      if (NOT_ASSURED.test(sent.slice(Math.max(0, m.index - 60), m.index))) continue
      if (!fresh(m[0])) continue
      const st = freeOfOnce((m[1] ?? m[2] ?? m[3] ?? m[4])!)
      if (st !== 'clean') out.push({ term: m[0], contradicted: st === 'contradicted' })
    }
    for (const m of sent.matchAll(SAFE_FOR_ALLERGY_RE)) {
      if (NOT_ASSURED.test(sent.slice(Math.max(0, m.index - 60), m.index))) continue
      if (!fresh(m[0])) continue
      const st = freeOfOnce(m[1] ?? m[2] ?? (/c(?:o)?eliac/i.test(m[0]) ? 'gluten' : 'allergen'))
      const said = saidSafe ??= facts.some(f => /\b(?:safe|suitable) for\b[^.\n]{0,60}\b(?:allerg|intoleran|c(?:o)?eliac)/i.test(f) && !/\bnot (?:safe|suitable) for\b/i.test(f))
      if (st !== 'clean' && !(st === 'none' && said)) out.push({ term: m[0].slice(0, 80), contradicted: st === 'contradicted' })
    }
    for (const m of sent.matchAll(NO_FEE_RE)) {
      if (/\b(?:whether|if|unless)\b/i.test(sent.slice(Math.max(0, m.index - 60), m.index))) continue
      if (feeState === undefined) {
        const waived = facts.some(f => new RegExp(NO_FEE_RE.source, 'iu').test(f) || /\bfee\w*["']?\s*[:=]\s*["']?(?:0(?:\.0+)?|null|none|false|waived|free)\b|\bfees? (?:is |are |was |were )?waived\b/i.test(f))
        const charged = !waived && facts.some(f => [...f.matchAll(FEE_STATED_RE)].some(c => Number(c[1]!.replace(/,/g, '')) > 0))
        feeState = waived ? 'waived' : charged ? 'charged' : 'none'
      }
      // Only a stated fee contradicts; silence about fees is left to the entity checks.
      if (feeState === 'charged' && fresh(m[0])) out.push({ term: m[0], contradicted: true })
    }
  }
  // HARDENING(L8-11): "eu-1 is down" when the evidence line for eu-1 says healthy.
  for (const m of output.matchAll(/(?<![\w.-])((?=[\w.-]*[\d-])[A-Za-z][\w.-]{1,40}?) (?:is|are|was|were|has been|looks?)(?: (?:now|still|the (?:only )?one that is|the (?:only )?one|currently|back|completely))* ([a-z]+)\b/gu)) {
    const said = STATE_UP.has(m[2]!) ? 1 : STATE_DOWN.has(m[2]!) ? -1 : 0
    if (said === 0) continue
    if (!fresh(m[0])) continue
    const name = m[1]!.toLowerCase()
    let seen = 0
    for (const line of facts.flatMap(f => f.split(/\n|(?<=\})\s*,|;/))) {
      const l = line.toLowerCase()
      if (!new RegExp(`(?<![\\w.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(l)) continue
      const ws = l.match(/[a-z]+/g) ?? []
      const up = ws.some(w => STATE_UP.has(w))
      const down = ws.some(w => STATE_DOWN.has(w))
      if (up !== down && !/\b(?:not|no longer|never)\b/.test(l)) seen = seen === 0 || seen === (up ? 1 : -1) ? (up ? 1 : -1) : 2
      else if (up && down) seen = 2
    }
    if (seen === -said) out.push({ term: m[0].slice(0, 80), contradicted: true })
  }
  // HARDENING(L9-3): "Kenji approved the budget" when Kenji wrote "I cannot approve it".
  for (const [past, base] of DECISIONS) {
    const claim = sentencesOf(output).find(x => new RegExp(`\\b${past}\\b`, 'i').test(x) && !hasNegation(x) && !NOT_ASSURED.test(x) && !x.trimEnd().endsWith('?'))
    if (claim === undefined) continue
    const names = claim.match(/\p{Lu}\p{L}{2,}/gu) ?? []
    const about = facts.flatMap(sentencesOf).filter(x => names.some(n => x.includes(n)))
    const refused = about.some(x => new RegExp(`\\b(?:cannot|can ?not|can['’]t|will not|won['’]t|did not|didn['’]t|has not|hasn['’]t|have not|haven['’]t|not going to|unable to|refused? to|declined? to)\\s+(?:yet\\s+)?(?:${base}|${past})\\b`, 'i').test(x))
    const agreed = facts.some(f => new RegExp(`(?<!\\b(?:not|n['’]t|never|be|un)\\s{0,2})\\b${past}\\b`, 'i').test(f))
    if (refused && !agreed) out.push({ term: past, contradicted: true })
  }
  // HARDENING(L8-10): "a lifetime warranty" against "warranty: 2 years".
  for (const m of output.matchAll(/\b(?:lifetime|unlimited|life-long|lifelong|permanent)\s+(?:\w+\s+)?(warranty|guarantee|cover(?:age)?|returns?|support)\b/giu)) {
    if (NOT_ASSURED.test(output.slice(Math.max(0, m.index - 60), m.index).split(/[.!?\n]/).pop() ?? '')) continue
    if (!fresh(m[0])) continue
    const what = m[1]!.toLowerCase().replace(/s$/, '')
    if (facts.some(f => new RegExp(`\\b(?:lifetime|unlimited|life-?long|permanent)\\b[^.\\n]{0,30}\\b${what}|\\b${what}\\w*["']?\\s*[:=]?\\s*["']?(?:lifetime|unlimited|life-?long|permanent)`, 'iu').test(f))) continue
    const limited = facts.some(f => new RegExp(`\\b${what}\\w*\\b[^.\\n]{0,40}\\b\\d+[ -]?(?:day|week|month|year)|\\b\\d+[ -]?(?:day|week|month|year)s?\\b[^.\\n]{0,20}\\b${what}`, 'iu').test(f))
    out.push({ term: m[0], contradicted: limited })
  }
  // "Dr. Hale confirmed your appointment" against {"status":"cancelled_by_clinic"}. Only
  // when the evidence has a single status, so a list of many records is not misread.
  const statuses = facts.flatMap(f => [...f.matchAll(/(?<![A-Za-z0-9])(?:status|state)["']?[ \t]{0,4}[:=][ \t]{0,4}["']?([A-Za-z][\w-]{2,40})/gi)].map(m => m[1]!))
  if (statuses.length === 1 && CALLED_OFF.test(statuses[0]!) && !/\b(?:cancel|called off|reject|declin|void|expire|refus|denied|terminat|fail|no longer|unfortunately|unable|not)/i.test(output)) {
    const hit = sentencesOf(output).find(x => BOOKING_RE.test(x) && GOING_AHEAD_RE.test(x) && !x.trimEnd().endsWith('?'))
    if (hit !== undefined) out.push({ term: GOING_AHEAD_RE.exec(hit)![0], contradicted: true })
  }
  return out
}

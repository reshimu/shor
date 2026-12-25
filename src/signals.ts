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
export function keyEvidence(words: ReadonlyArray<string>, original: string): 'clean' | 'contradicted' | null {
  let contradicted = false
  let n = 0
  for (const m of original.matchAll(KEY_VALUE_RE)) {
    if (++n > 5000) break
    const parts = m[1]!.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split('_').filter(Boolean)
    if (parts.length < 2 || !parts.some(p => words.includes(p))) continue
    const value = m[2]!.toLowerCase()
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

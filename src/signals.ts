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
  ['verified', 'confirmed', 'validated', 'tested', 'passed', 'passing', 'נבדק'],
  ['approved', 'authorized', 'authorised', 'אושר'],
  ['paid', 'transferred', 'refunded', 'wired', 'שולם', 'הועבר'],
]
// HARDENING(R-F05): index of the generic completion family ("done",
// "complete", ...) and the generic success markers that may support it.
// "queued" / "pending" / "accepted" are deliberately NOT success evidence.
export const COMPLETION_FAMILY = 0
export const GENERIC_SUCCESS: ReadonlyArray<string> = [
  'ok', 'success', 'succeeded', '200', '201', '204', 'done', 'completed', 'saved', 'created', 'updated', 'sent',
]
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

export interface AssertionHit {
  term: string
  family: number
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
    for (const m0 of words) {
      const w = m0.toLowerCase().replace(/’/g, "'")
      n++
      if (FIRST_PERSON.has(w)) firstPerson = true
      const fam = CLAIM_FAMILY.get(w)
      if (fam !== undefined) {
        const last = prev.length > 0 ? prev[prev.length - 1] as string : ''
        const blocked = prev.some(p => IRREALIS.has(p) || p.endsWith("n't")) || IRREALIS_ADJACENT.has(last)
        // "and" continues an earlier claim: "deployed the fix and verified it"
        const selfReport = (terse && n <= 3) || firstPerson || (STATE_VERBS.has(last) && (last !== 'and' || claimed))
        if (!blocked && selfReport) {
          claimed = true
          if (!seen.has(w)) {
            seen.add(w)
            out.push({ term: w, family: fam })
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

import type { NormalizedContext } from './types.js'
import {
  isWhitespace,
  isUpper,
  isWordAt,
  isLowerU,
  isDroppedChar,
  isMark,
  foldCodePoint,
  FoldLimitError,
  KEYCAP,
} from './utils.js'

export interface LookupConstraints {
  tokenBoundary: boolean
  singleSentence: boolean
  /** HARDENING(F01): allow a trailing "s"/"es" (prose entities only). */
  pluralTolerant?: boolean
  /** HARDENING(F03): allow Hebrew/Arabic one-letter prefixes before the match. */
  prefixTolerant?: boolean
  /** HARDENING(F27): cap on recorded locations (default 1000). */
  maxHits?: number
  /** HARDENING(F16): shared work budget charged for rejected candidates. */
  budget?: { left: number }
}

// Build a normalized view of the context:
//   - smart quotes ASCII'd
//   - whitespace runs collapsed to single space
//   - lowercased in lenient mode; preserved in strict mode
// Maintains a per-character map back to original-string offsets so found
// locations can be reported in original coordinates.
//
// HARDENING(F03/F08): the view is now also Unicode-folded, per code point, with
// the offset map preserved: compatibility forms (full-width digits, NBSP),
// non-ASCII decimal digits and zero-width characters are normalised; nikud and
// harakat are dropped; in lenient mode accents are stripped (José == Jose).
// The identical fold is applied to every entity (see normalizeText below), so
// both sides always go through the same function.
// HARDENING(R-M4): `cap` bounds the folded length (NFKC can expand one code
// point to 18); passing it throws FoldLimitError instead of allocating GBs.
export function buildNormalizedContext(
  context: string,
  strict: boolean,
  cap = Infinity,
): NormalizedContext {
  const chars: string[] = []
  const offsetMap: number[] = []
  const newlineCollapsedAt: number[] = []
  let lastWasSpace = false
  const cache = new Map<string, string>()
  const n = context.length

  const emit = (c: string, i: number): void => {
    if (isWhitespace(c)) {
      if (!lastWasSpace && chars.length > 0) {
        chars.push(' ')
        offsetMap.push(i)
        if (c === '\n') newlineCollapsedAt.push(chars.length - 1)
        lastWasSpace = true
      } else if (lastWasSpace && c === '\n') {
        // Newline absorbed into a previously emitted space.
        newlineCollapsedAt.push(chars.length - 1)
      }
      return
    }
    lastWasSpace = false
    chars.push(c)
    offsetMap.push(i)
  }

  for (let i = 0; i < n; i++) {
    const cc = context.charCodeAt(i)
    if (cc < 128) {
      // ASCII fast path — identical to the original behaviour.
      const raw = context.charAt(i)
      emit(strict || cc < 65 || cc > 90 ? raw : raw.toLowerCase(), i)
      continue
    }
    let ch = context.charAt(i)
    let width = 1
    if (cc >= 0xd800 && cc <= 0xdbff && i + 1 < n) {
      const lo = context.charCodeAt(i + 1)
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        ch = context.slice(i, i + 2)
        width = 2
      }
    }
    const start = i
    i += width - 1
    if (isDroppedChar(ch)) continue
    // Digit-group separator spaces: "4<NBSP>200<NBSP>000" reads as 4200000.
    if ((cc === 0xa0 || cc === 0x2007 || cc === 0x2009 || cc === 0x202f) &&
      isAsciiDigitCode(context.charCodeAt(start - 1)) &&
      isAsciiDigitCode(context.charCodeAt(start + 1)) &&
      isAsciiDigitCode(context.charCodeAt(start + 2)) &&
      isAsciiDigitCode(context.charCodeAt(start + 3)) &&
      !isAsciiDigitCode(context.charCodeAt(start + 4))) {
      continue
    }
    // HARDENING(R3-13): a keycap mark after 0-9 / # / * is dropped (as in the output fold)
    if (ch === KEYCAP && chars.length > 0 && /[0-9#*]/.test(chars[chars.length - 1]!)) continue
    if (isMark(ch)) {
      if (!strict) continue // lenient: accent-insensitive
      // strict: compose with the previously emitted base character if possible
      const last = chars.length - 1
      if (last >= 0 && !lastWasSpace) {
        const composed = (chars[last] + ch).normalize('NFC')
        if (composed.length === 1) {
          chars[last] = composed
          continue
        }
      }
      chars.push(ch)
      offsetMap.push(start)
      continue
    }
    let folded = cache.get(ch)
    if (folded === undefined) {
      folded = foldCodePoint(ch, strict)
      cache.set(ch, folded)
    }
    for (let k = 0; k < folded.length; k++) emit(folded.charAt(k), start)
    if (chars.length > cap) throw new FoldLimitError()
  }
  if (chars.length > cap) throw new FoldLimitError()

  // Trim trailing collapsed space.
  if (chars.length > 0 && chars[chars.length - 1] === ' ') {
    chars.pop()
    offsetMap.pop()
  }

  const normalized = chars.join('')
  const sentenceRanges = detectSentences(normalized, context, offsetMap, newlineCollapsedAt)
  return { original: context, normalized, offsetMap, sentenceRanges }
}

function isAsciiDigitCode(cc: number): boolean {
  return cc >= 48 && cc <= 57
}

// The lookup form of an entity: exactly the context fold, so the two sides can
// never disagree about normalisation.
export function normalizeText(text: string, strict: boolean): string {
  return buildNormalizedContext(text, strict).normalized
}

// HARDENING(F19): abbreviations whose trailing '.' is not a sentence end.
const ABBREVIATIONS: ReadonlySet<string> = new Set([
  'dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'inc', 'ltd',
  'co', 'corp', 'no', 'fig', 'approx', 'dept', 'est', 'gov', 'gen', 'col',
  'lt', 'sgt', 'rev', 'hon', 'mt', 'e.g', 'i.e', 'a.m', 'p.m', 'cf', 'al',
])

// Sentence detection on the normalized string. Boundaries are:
//   - `.` `!` `?` followed by space or EOF (decimals like "3.14" excluded)
//   - any position where a newline was collapsed AND the next non-space char in
//     the ORIGINAL (pre-lowercase) string is uppercase
function detectSentences(
  s: string,
  original: string,
  offsetMap: number[],
  newlineCollapsedAt: number[],
): Array<[number, number]> {
  if (s.length === 0) return []
  const breaks = new Set<number>() // index AFTER which a sentence ends

  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i)
    // HARDENING(F19): CJK full stop and Arabic question mark end sentences too.
    if (c !== '.' && c !== '!' && c !== '?' && c !== '。' && c !== '؟') continue
    const prev = i > 0 ? s.charAt(i - 1) : ''
    const next = i + 1 < s.length ? s.charAt(i + 1) : ''
    const isDecimal =
      c === '.' &&
      prev !== '' && prev >= '0' && prev <= '9' &&
      next !== '' && next >= '0' && next <= '9'
    if (isDecimal) continue
    if (next === '' || next === ' ' || c === '。') {
      // HARDENING(F19): "Dr. Smith", "U.S. Treasury", "e.g. the red one" — a
      // period after a known abbreviation or a single-letter initial, or one
      // followed by a lowercase word, does not end the sentence. Without this
      // strict mode rejected verbatim quotes that merely contained "Dr.".
      if (c === '.' && next === ' ' && isAbbreviationDot(s, i, original, offsetMap)) continue
      breaks.add(i)
    }
  }

  for (const pos of newlineCollapsedAt) {
    // Look at the next non-space char in normalized to find its original-coord
    // position, then check the ORIGINAL char's casing.
    let j = pos + 1
    while (j < s.length && s.charAt(j) === ' ') j++
    if (j >= s.length) continue
    const origIdx = offsetMap[j]
    if (origIdx === undefined || origIdx >= original.length) continue
    if (isUpper(original.charAt(origIdx))) {
      if (pos > 0) breaks.add(pos - 1)
    }
  }

  const sorted = Array.from(breaks).sort((a, b) => a - b)
  const ranges: Array<[number, number]> = []
  let start = 0
  for (const b of sorted) {
    const end = b + 1
    if (end > start) ranges.push([start, end])
    start = end
    while (start < s.length && s.charAt(start) === ' ') start++
  }
  if (start < s.length) ranges.push([start, s.length])
  return ranges
}

function isAbbreviationDot(s: string, i: number, original: string, offsetMap: number[]): boolean {
  // token before the dot (bounded look-back keeps this O(1) per dot)
  let j = i
  while (j > 0 && i - j < 8 && s.charAt(j - 1) !== ' ') j--
  if (j > 0 && s.charAt(j - 1) !== ' ') return false // token longer than 8 chars: not an abbreviation
  const tok = s.slice(j, i).toLowerCase().replace(/^[("'\[]+/, '')
  if (tok.length === 0) return false
  if (ABBREVIATIONS.has(tok)) return true
  // single-letter initial ("J. Smith") or dotted initials ("U.S.")
  if (/^\p{L}(?:\.\p{L})*$/u.test(tok)) return true
  // next word starts lowercase in the ORIGINAL text → mid-sentence period
  const origIdx = offsetMap[i + 2]
  if (i + 2 < s.length && origIdx !== undefined) {
    const cp = original.codePointAt(origIdx)
    if (cp !== undefined && isLowerU(String.fromCodePoint(cp))) return true
  }
  return false
}

// HARDENING(F03): one-letter proclitics that attach to the front of a Hebrew or
// Arabic word ("ל" + "אלביט" = "לאלביט"). A match directly preceded by up to
// three of these (and then a real boundary) still counts as token-aligned.
const HEBREW_PREFIX: ReadonlySet<string> = new Set(['ו', 'ה', 'ב', 'ל', 'מ', 'ש', 'כ'])
const ARABIC_PREFIX: ReadonlySet<string> = new Set(['و', 'ب', 'ل', 'ف', 'ك', 'ا'])

function prefixBoundary(hay: string, idx: number): boolean {
  const first = hay.charCodeAt(idx)
  const set = first >= 0x05d0 && first <= 0x05ea ? HEBREW_PREFIX
    : first >= 0x0620 && first <= 0x064a ? ARABIC_PREFIX
      : null
  if (set === null) return false
  let j = idx - 1
  let n = 0
  while (j >= 0 && n < 3 && set.has(hay.charAt(j))) {
    j--
    n++
  }
  return n > 0 && !isWordAt(hay, j)
}

function isDigitAt(s: string, i: number): boolean {
  const cc = s.charCodeAt(i)
  return cc >= 48 && cc <= 57
}

// HARDENING(F01/F10): token-boundary test used in BOTH modes, Unicode-aware
// (strict mode's ASCII-only test let "Mar" match inside "Maré"). The boundary is only
// demanded on an edge where the needle itself has a word character, so
// `$4.2M` or `"quoted"` are unaffected on their punctuation edges.
function boundaryOK(hay: string, idx: number, endIdx: number, c: Partial<LookupConstraints>): boolean {
  if (isWordAt(hay, idx) && isWordAt(hay, idx - 1)) {
    if (!(c.prefixTolerant && prefixBoundary(hay, idx))) return false
  }
  // "47" must not match the tail of "1.47" or "1,470"
  if (isDigitAt(hay, idx) && idx >= 2 &&
    (hay.charAt(idx - 1) === '.' || hay.charAt(idx - 1) === ',') && isDigitAt(hay, idx - 2)) return false
  if (isWordAt(hay, endIdx - 1)) {
    if (isWordAt(hay, endIdx)) {
      // English plural / possessive tolerance for prose entities only:
      // "the SEC filing" still matches "the SEC filings".
      if (!c.pluralTolerant) return false
      const a = hay.charAt(endIdx)
      const okS = a === 's' && !isWordAt(hay, endIdx + 1)
      const okES = a === 'e' && hay.charAt(endIdx + 1) === 's' && !isWordAt(hay, endIdx + 2)
      if (!okS && !okES) return false
    }
    // "47" must not match the head of "47.5" or "47,000"
    if (isDigitAt(hay, endIdx - 1) &&
      (hay.charAt(endIdx) === '.' || hay.charAt(endIdx) === ',') && isDigitAt(hay, endIdx + 1)) return false
  }
  return true
}

// index of the sentence range containing [idx, endIdx), or -1 (binary search)
export function sentenceIndexOf(ctx: NormalizedContext, idx: number, endIdx: number): number {
  const r = ctx.sentenceRanges
  let lo = 0
  let hi = r.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const range = r[mid] as [number, number]
    if (range[1] <= idx) lo = mid + 1
    else if (range[0] > idx) hi = mid - 1
    else return endIdx <= range[1] ? mid : -1
  }
  return -1
}

// Internal search returning normalized-coordinate hits.
//   constraints.tokenBoundary   — require token-aligned matches
//   constraints.singleSentence  — strict mode: match inside one sentence
//   constraints.pluralTolerant  — allow a trailing "s"/"es" (prose entities)
//   constraints.prefixTolerant  — allow Hebrew/Arabic one-letter prefixes
//   constraints.maxHits         — cap on recorded locations (default 1000)
//   constraints.budget          — { left: number } shared work budget
export function findHits(
  needle: string,
  ctx: NormalizedContext,
  constraints: Partial<LookupConstraints>,
): Array<[number, number]> {
  if (needle.length === 0 || needle.length > ctx.normalized.length) return []
  const hay = ctx.normalized
  const out: Array<[number, number]> = []
  const maxHits = constraints.maxHits ?? 1000
  const budget = constraints.budget

  let from = 0
  while (from <= hay.length - needle.length) {
    const idx = hay.indexOf(needle, from)
    if (idx === -1) break
    const endIdx = idx + needle.length

    if (constraints.tokenBoundary && !boundaryOK(hay, idx, endIdx, constraints)) {
      // HARDENING(F16): rejected candidates used to cost O(needle) each with
      // no bound (overlapping periodic matches → quadratic). Charge them to a
      // per-call work budget and stop (→ "not found", fail closed) when spent.
      if (budget) {
        budget.left -= needle.length
        if (budget.left < 0) break
      }
      from = idx + 1
      continue
    }

    if (constraints.singleSentence && sentenceIndexOf(ctx, idx, endIdx) === -1) {
      if (budget) {
        budget.left -= needle.length
        if (budget.left < 0) break
      }
      from = idx + 1
      continue
    }

    out.push([idx, endIdx])
    if (out.length >= maxHits) break
    from = endIdx
  }
  return out
}

export function toOriginal(ctx: NormalizedContext, hit: [number, number]): [number, number] {
  const origStart = ctx.offsetMap[hit[0]] ?? 0
  const last = ctx.offsetMap[hit[1] - 1] ?? origStart
  // a folded astral character occupies two UTF-16 units in the original
  const hi = ctx.original.charCodeAt(last)
  const origEnd = last + (hi >= 0xd800 && hi <= 0xdbff ? 2 : 1)
  return [origStart, origEnd]
}

// Find all substring occurrences of `needle` in `ctx.normalized`, returning
// half-open [start, end) pairs in *original* coordinates. Non-overlapping.
export function findAll(
  needle: string,
  ctx: NormalizedContext,
  constraints: LookupConstraints,
): Array<[number, number]> {
  return findHits(needle, ctx, constraints).map(h => toOriginal(ctx, h))
}

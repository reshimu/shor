// Small primitives used by the extractor, lookup, and classifier.
// No runtime deps; no I/O.

export const DEFAULT_STOPWORDS: ReadonlySet<string> = new Set([
  'a', 'an', 'the',
  'i', 'you', 'he', 'she', 'it', 'we', 'they',
  'me', 'him', 'her', 'us', 'them',
  'my', 'your', 'his', 'our', 'their',
  'is', 'are', 'was', 'were', 'be',
  'have', 'has', 'had', 'do', 'did',
  'and', 'or', 'but', 'not',
  'of', 'in', 'on', 'at', 'to', 'for', 'with', 'by', 'as',
])

// HARDENING(F13): the 42-word list above is the documented default and is left
// untouched. This second built-in list holds sentence-initial function words
// ("However", "This", "Please", ...) that the single-capitalised-word heuristic
// mistook for proper nouns. It is applied only when the caller did NOT pass
// `options.stopwords` (which stays fully substitutive, as documented).
export const FUNCTION_WORDS: ReadonlySet<string> = new Set([
  'this', 'that', 'these', 'those', 'there', 'here', 'then', 'thus', 'hence',
  'however', 'therefore', 'moreover', 'furthermore', 'meanwhile', 'otherwise',
  'additionally', 'also', 'although', 'though', 'because', 'since', 'while',
  'when', 'where', 'what', 'which', 'who', 'whom', 'whose', 'why', 'how',
  'if', 'unless', 'until', 'once', 'after', 'before', 'during', 'between',
  'so', 'yet', 'nor', 'either', 'neither', 'both', 'each', 'every', 'all',
  'any', 'some', 'most', 'many', 'much', 'more', 'less', 'few', 'several',
  'no', 'none', 'nothing', 'something', 'anything', 'everything',
  'someone', 'anyone', 'everyone', 'nobody',
  'please', 'thanks', 'thank', 'sorry', 'hello', 'hi', 'hey', 'dear',
  'yes', 'ok', 'okay', 'sure', 'great', 'good', 'well', 'now', 'next',
  'first', 'second', 'third', 'finally', 'lastly', 'overall', 'instead',
  'note', 'notes', 'summary', 'update', 'step', 'steps', 'result', 'results',
  'done', 'task', 'error', 'warning', 'success', 'status', 'todo',
  'let', 'lets', 'will', 'would', 'should', 'could', 'can', 'may', 'might',
  'must', 'shall', 'does', 'did', 'done', 'been', 'being', 'am',
  'from', 'into', 'onto', 'over', 'under', 'about', 'above', 'below',
  'through', 'without', 'within', 'against', 'per', 'via', 'upon', 'than',
  'only', 'just', 'still', 'even', 'again', 'already', 'always', 'never',
  'its', 'mine', 'yours', 'ours', 'theirs', 'myself', 'yourself', 'itself',
  'based', 'given', 'according', 'regarding', 'using', 'see', 'use',
  // calendar words are not names ("on Tuesday", "in October")
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'today', 'tomorrow', 'yesterday',
  "i'll", "i've", "i'm", "i'd", "it's", "that's", "there's", "here's",
  "let's", "what's", "don't", "doesn't", "didn't", "can't", "won't",
  "isn't", "aren't", "wasn't", "weren't", "we'll", "we've", "we're",
  "you'll", "you've", "you're", "they'll", "they've", "they're",
])

const SMART_QUOTE_MAP: Readonly<Record<string, string>> = {
  '“': '"', '”': '"',
  '‘': "'", '’': "'",
  '«': '"', '»': '"',
  '′': "'", '″': '"',
  // HARDENING(F07): further typographic quote forms (German/Hebrew/CJK) so the
  // inner text of a quote compares equal whichever glyphs either side used.
  '„': '"', '‟': '"', '‚': "'", '‛': "'", '‹': "'", '›': "'",
  '״': '"', '׳': "'", '「': '"', '」': '"', '『': '"', '』': '"',
}

export function replaceSmartQuote(c: string): string {
  return SMART_QUOTE_MAP[c] ?? c
}

export function normalizeSmartQuotes(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i)
    out += SMART_QUOTE_MAP[c] ?? c
  }
  return out
}

export function isWhitespace(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v'
}

export function isLetter(c: string): boolean {
  const cc = c.charCodeAt(0)
  return (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122)
}

export function isDigit(c: string): boolean {
  const cc = c.charCodeAt(0)
  return cc >= 48 && cc <= 57
}

export function isUpper(c: string): boolean {
  const cc = c.charCodeAt(0)
  return cc >= 65 && cc <= 90
}

export function isWordChar(c: string): boolean {
  if (c === '_' || c === '$') return true
  return isLetter(c) || isDigit(c)
}

export function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

// ────────────────────────────────────────────────────────────────────────────
// HARDENING(F01/F03/F10): Unicode-aware primitives.
// ────────────────────────────────────────────────────────────────────────────

const UNI_WORD_RE = /[\p{L}\p{N}\p{M}]/u
const UNI_UPPER_RE = /\p{Lu}/u
const UNI_LOWER_RE = /\p{Ll}/u

// Unicode token-boundary test: is the code point at UTF-16 index `i` of `s` a
// letter, digit, combining mark or underscore? ASCII fast path first.
export function isWordAt(s: string, i: number): boolean {
  if (i < 0 || i >= s.length) return false
  const cc = s.charCodeAt(i)
  if (cc < 128) {
    return (cc >= 48 && cc <= 57) || (cc >= 65 && cc <= 90) ||
      (cc >= 97 && cc <= 122) || cc === 95
  }
  // Low surrogate: test the whole code point that started one unit earlier.
  if (cc >= 0xdc00 && cc <= 0xdfff && i > 0) {
    const cp = s.codePointAt(i - 1)
    if (cp !== undefined && cp > 0xffff) return UNI_WORD_RE.test(String.fromCodePoint(cp))
  }
  const cp = s.codePointAt(i)
  return cp !== undefined && UNI_WORD_RE.test(String.fromCodePoint(cp))
}

export function isUpperU(c: string): boolean {
  return c !== '' && UNI_UPPER_RE.test(c)
}

export function isLowerU(c: string): boolean {
  return c !== '' && UNI_LOWER_RE.test(c)
}

// Characters removed on BOTH sides before anything else looks at the text:
// zero-width / bidi / soft-hyphen format characters (an agent can splice them
// into "Jo<ZWSP>hn" to dodge extraction), Hebrew nikud + cantillation, Arabic
// harakat and tatweel (pointed and unpointed spellings must compare equal).
const DROP_RE = /[\u{00AD}\u{200B}-\u{200F}\u{202A}-\u{202E}\u{2060}-\u{2064}\u{FEFF}\u{0591}-\u{05BD}\u{05BF}\u{05C1}\u{05C2}\u{05C4}\u{05C5}\u{05C7}\u{064B}-\u{065F}\u{0670}\u{0640}]/u
const DROP_RE_G = new RegExp(DROP_RE.source, 'gu')

export function isDroppedChar(c: string): boolean {
  return DROP_RE.test(c)
}

const MARK_RE = /\p{M}/u
const MARK_RE_G = /\p{M}/gu
const ND_RE = /\p{Nd}/u

function asciiDigitFor(cp: number): string {
  // Unicode decimal digits come in contiguous runs of ten (0..9).
  let v = 0
  while (v < 9 && ND_RE.test(String.fromCodePoint(cp - v - 1))) v++
  return String.fromCharCode(48 + v)
}

// Fold ONE code point (given as a string) to its lookup form.
//   lenient: NFKD, combining marks stripped, lowercased  (José == jose)
//   strict : NFKC, case and accents preserved
// Either way: full-width forms and exotic spaces go to ASCII, non-ASCII decimal
// digits go to 0-9, the Unicode minus goes to '-', typographic quotes to ASCII.
export function foldCodePoint(ch: string, strict: boolean): string {
  const q = SMART_QUOTE_MAP[ch]
  if (q !== undefined) return q
  if (ch === '\u{2028}' || ch === '\u{2029}') return '\n'
  if (ch === '\u{2212}') return '-'
  let t: string
  try {
    t = ch.normalize(strict ? 'NFKC' : 'NFKD')
  } catch {
    t = ch // lone surrogate etc.
  }
  if (!strict) t = t.replace(MARK_RE_G, '').toLowerCase()
  let out = ''
  for (const p of t) {
    const cp = p.codePointAt(0) as number
    if (cp > 127 && ND_RE.test(p)) out += asciiDigitFor(cp)
    else if (cp > 127 && /\p{Zs}/u.test(p)) out += ' '
    else out += SMART_QUOTE_MAP[p] ?? p
  }
  return out
}

export function isMark(ch: string): boolean {
  return MARK_RE.test(ch)
}

const NON_ASCII_RE = /[^\x00-\x7F]/

// HARDENING(F08): fold the agent OUTPUT before extraction. Case, accents and
// quote glyphs are preserved (the scanners need them); compatibility forms
// (full-width digits, NBSP, thin space), non-ASCII digits, zero-width
// characters, nikud/harakat and digit-group spaces are normalised away so they
// cannot be used to hide an entity from the scanners.
export function foldOutput(s: string): string {
  if (!NON_ASCII_RE.test(s)) return s
  let t = s.replace(GROUP_SPACE_RE, '')
  try {
    t = t.normalize('NFKC')
  } catch {
    // keep un-normalised text
  }
  t = t.replace(DROP_RE_G, '')
    .replace(/[\u{2028}\u{2029}]/gu, '\n')
    .replace(/\u{2212}/gu, '-')
    .replace(/[^\S\n\r\t\f\v ]/g, ' ')
  if (NON_ASCII_RE.test(t)) {
    t = t.replace(/[^\x00-\x7F]/gu, p => (ND_RE.test(p) ? asciiDigitFor(p.codePointAt(0) as number) : p))
  }
  return t
}

// "4 200 000" written with NBSP / thin / narrow no-break spaces as the
// thousands separator. Only those dedicated separator spaces are joined; an
// ordinary space between digit groups is left alone ("rows 3 200 100").
export const GROUP_SPACE_RE = /(?<=\d)[\u{00A0}\u{2007}\u{2009}\u{202F}](?=\d{3}(?!\d))/gu

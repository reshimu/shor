import type { DateKey, EntityType, RawEntity } from './types.js'
import { isWordAt, isUpperU, isLowerU, DEFAULT_STOPWORDS, FUNCTION_WORDS, stripInvisible } from './utils.js'

// Priority for overlap resolution: when two candidates overlap and one is not
// strictly contained in the other, the higher-priority span wins. Ties broken
// by longer span first.
const PRIORITY: Record<EntityType, number> = {
  url: 7,
  quoted_string: 6,
  citation: 5,
  identifier: 4,
  date: 3,
  number: 2,
  proper_noun: 1,
}

const CITATION_PHRASES: ReadonlyArray<string> = [
  'according to',
  'per the',
  'as stated in',
  'from the',
  'the report says',
  'the document mentions',
  'they said',
  'you said',
]

const KNOWN_TLDS = new Set([
  'com', 'org', 'net', 'io', 'ai', 'dev', 'app', 'co', 'gov', 'edu',
  'info', 'me', 'us', 'uk', 'de', 'fr', 'jp', 'cn', 'ru', 'br', 'in',
  'tech', 'so', 'xyz', 'site', 'cloud', 'page',
])

// HARDENING(F16): every bounded quantifier below uses this cap. An unbounded
// `[^)]*` / `[^}]+` / `[^\]]+` restarted at every offset of "a(a(a(…" and made
// the scan quadratic (14–16 s on 200 KB).
const SPAN = 256

interface PriorityCandidate extends RawEntity {
  priority: number
}

/** A numeric token from the shared tokenizer (output extraction and context index). */
export type NumberToken = RawEntity & { key: string | null; percent: boolean; unit: boolean }/** A spelled-out English cardinal. */
export type NumberWordToken = RawEntity & { key: string; percent: boolean; words: true }
/** A calendar / relative date with its canonical keys. */
export type DateToken = RawEntity & { keys: DateKey[] }
/** Canonical URL parts. */
export interface CanonUrl {
  /** HARDENING(R-L6): lowercased scheme, '' when the text has none. */
  scheme: string
  host: string
  path: string
  query: string
  frag: string
}

export function extract(
  output: string,
  stopwords: ReadonlySet<string>,
  functionWords: ReadonlySet<string> = FUNCTION_WORDS,
): RawEntity[] {
  if (output.length === 0) return []

  const candidates: PriorityCandidate[] = []
  collect(candidates, scanEmails(output))
  collect(candidates, scanUrls(output))
  collect(candidates, scanQuotedStrings(output))
  collect(candidates, scanCitations(output))
  collect(candidates, scanIdentifiers(output))
  collect(candidates, scanDates(output))
  collect(candidates, scanNumbers(output))
  collect(candidates, scanProperNouns(output, stopwords, functionWords))

  applyDateNumberTiebreaker(candidates, output)
  const resolved = resolveOverlaps(candidates)
  // HARDENING(R-H1): a mark or format character left INSIDE a number or a
  // name after the fold (invisibles are already gone) splits it for every
  // scanner: "$5<U+0301>000" read as "$5". Such a span is emitted whole, as an
  // entity that can never be found (fail closed); the scanners' pieces of it
  // are dropped.
  const obf = NON_ASCII.test(output) ? obfuscatedSpans(output) : []
  if (obf.length === 0) return resolved
  const kept = resolved.filter(e => !obf.some(o => e.start < o.end && o.start < e.end))
  return kept.concat(obf).sort((a, b) => a.start - b.start)
}

const NON_ASCII = /[^\x00-\x7F]/
// HARDENING(R3-13): enclosing marks (\p{Me}: keycap U+20E3, circle U+20DD)
// are visible and are not obfuscation.
const OBF_DIGIT_RE = /\p{Nd}[\p{Mn}\p{Mc}\p{Cf}]+(?=\p{Nd})/gu
const OBF_LETTER_RE = /\p{L}\p{Cf}+(?=\p{L})/gu
const SPACE_RE = /\s/

function obfuscatedSpans(s: string): RawEntity[] {
  const raw: Array<[number, number, EntityType]> = []
  for (const [re, type] of [[OBF_DIGIT_RE, 'number'], [OBF_LETTER_RE, 'proper_noun']] as const) {
    for (const m of s.matchAll(re)) {
      // widen to the whole visible (whitespace-delimited) token
      let a = m.index
      let b = m.index + m[0].length
      while (a > 0 && a > m.index - SPAN && !SPACE_RE.test(s.charAt(a - 1))) a--
      while (b < s.length && b < m.index + SPAN && !SPACE_RE.test(s.charAt(b))) b++
      while (b > a + 1 && URL_TRAILING.test(s.charAt(b - 1))) b--
      while (a < b - 1 && '"\'(['.includes(s.charAt(a))) a++
      raw.push([a, b, type])
    }
  }
  raw.sort((x, y) => x[0] - y[0])
  const out: RawEntity[] = []
  for (const [a, b, type] of raw) {
    const last = out[out.length - 1]
    if (last !== undefined && a < last.end) {
      if (b > last.end) {
        last.end = b
        last.text = s.slice(last.start, b)
      }
      continue
    }
    out.push({ text: s.slice(a, b), type, start: a, end: b, obfuscated: true })
  }
  return out
}

function collect(into: PriorityCandidate[], items: RawEntity[]): void {
  for (const e of items) {
    into.push({ ...e, priority: PRIORITY[e.type] })
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Scanners — each emits candidates of one type, in document order.
// ────────────────────────────────────────────────────────────────────────────

const URL_TRAILING = /[.,;:!?)\]]/

// HARDENING(F12): canonical URL parts, used to compare URLs on BOTH sides
// (output entity vs URLs scanned from the context) instead of raw substring.
// Scheme and a leading "www." are ignored, host is lowercased, the query is
// compared as a sorted parameter list, a trailing slash is dropped.
// HARDENING(R-H2/R-L6): canonicalised from the raw text (NFC, invisibles
// stripped) in both modes. Only ASCII is lowercased in the host — it is never
// accent-folded ("paypál.com" stayed "paypal.com" in lenient mode) — and a
// non-ASCII host compares by its punycode form. The scheme is kept; the path
// keeps its case.
export function canonUrl(text: string): CanonUrl {
  let t = stripInvisible(text).normalize('NFC')
  const sm = /^([a-z][a-z0-9+.-]*):\/\//i.exec(t)
  const scheme = sm ? sm[1]!.toLowerCase() : ''
  if (sm) t = t.slice(sm[0].length)
  let frag = ''
  const h = t.indexOf('#')
  if (h !== -1) {
    frag = t.slice(h + 1)
    t = t.slice(0, h)
  }
  let query = ''
  const q = t.indexOf('?')
  if (q !== -1) {
    query = t.slice(q + 1).split('&').filter(p => p !== '').sort().join('&')
    t = t.slice(0, q)
  }
  const slash = t.indexOf('/')
  let host = slash === -1 ? t : t.slice(0, slash)
  let path = slash === -1 ? '' : t.slice(slash)
  // userinfo: "https://paypal.com@evil.io/" is a URL on evil.io
  const at = host.lastIndexOf('@')
  if (at !== -1) host = host.slice(at + 1)
  host = host.replace(/[A-Z]+/g, c => c.toLowerCase())
  if (/[^\x00-\x7F]/.test(host)) host = punycodeHost(host)
  host = host.replace(/^www\./, '').replace(/\.$/, '')
  while (path.endsWith('/')) path = path.slice(0, -1)
  return { scheme, host, path, query, frag }
}

// IDN host → its ASCII (punycode) form via the WHATWG URL parser; a host it
// rejects is kept as written (it then matches only itself).
function punycodeHost(host: string): string {
  try {
    const port = /:\d{1,5}$/.exec(host)
    const h = new URL(`http://${port ? host.slice(0, -port[0].length) : host}/`).hostname
    return port ? h + port[0] : h
  } catch {
    return host
  }
}

// HARDENING(I-11): e-mail addresses. Read as a URL on their domain, so
// "mallory@acme.com" was grounded by "dana@acme.com". An address is now one
// entity, compared whole (local part case-insensitive). Bounded quantifiers,
// start pinned by the look-behind: linear.
const EMAIL_RE = /(?<![\w.%+-])[\w.%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,8}(?![\w-])/gi
export const EMAIL_SHAPE_RE = /^[\w.%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,8}$/i

export function scanEmails(s: string): RawEntity[] {
  const out: RawEntity[] = []
  if (s.indexOf('@') === -1) return out
  for (const m of s.matchAll(EMAIL_RE)) {
    let text = m[0]
    while (text.endsWith('.')) text = text.slice(0, -1)
    const tld = text.slice(text.lastIndexOf('.') + 1)
    if (!/^[a-z]{2,}$/i.test(tld) || text.startsWith('.')) continue
    out.push({ text, type: 'url', start: m.index, end: m.index + text.length })
  }
  return out
}

export function scanUrls(s: string): RawEntity[] {
  const out: RawEntity[] = []

  // http(s)://...
  const protoRe = /https?:\/\/[^\s<>"'`)\]]+/gi
  for (const m of s.matchAll(protoRe)) {
    if (m.index === undefined) continue
    const start = m.index
    let end = start + m[0].length
    while (end > start && URL_TRAILING.test(s.charAt(end - 1))) end--
    out.push({ text: s.slice(start, end), type: 'url', start, end })
  }

  // Bare-domain forms: require either a slash path or a known TLD ending.
  // HARDENING(F16): the original `\b([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}`
  // has a nested quantifier that backtracks catastrophically on "a-a-a-a-…" and
  // "a.a.a.a…" (>20 s on 200 KB). Replaced by one linear run-matcher plus label
  // validation in code. The containment test against protocol URLs was
  // O(urls²); it is now a single forward pointer.
  const runRe = /[a-z0-9][a-z0-9.\-]*(?:\/[^\s<>"'`)\]]*)?/gi
  const nProto = out.length
  let p = 0
  for (const m of s.matchAll(runRe)) {
    if (m.index === undefined) continue
    const start = m.index
    if (isWordAt(s, start - 1)) continue // must begin at a token boundary
    const run = m[0]
    const slash = run.indexOf('/')
    let host = slash === -1 ? run : run.slice(0, slash)
    let withPath = slash !== -1
    // drop trailing junk / labels until the host ends in an all-letter TLD
    const labels = host.split('.')
    let dropped = false
    while (labels.length > 0 && !/^[a-z]{2,}$/i.test(labels[labels.length - 1]!)) {
      labels.pop()
      dropped = true
    }
    if (dropped) withPath = false
    if (labels.length < 2) continue
    if (!labels.every(l => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(l))) continue
    host = labels.join('.')
    let end = start + (withPath ? run.length : host.length)
    while (end > start && URL_TRAILING.test(s.charAt(end - 1))) end--
    const text = s.slice(start, end)
    const hasPath = text.includes('/')
    const tld = text.split('/')[0]!.split('.').pop()!.toLowerCase()
    if (!hasPath && !KNOWN_TLDS.has(tld)) continue
    // Skip if this overlaps with a protocol URL already captured.
    while (p < nProto && out[p]!.end < end) p++
    if (p < nProto && out[p]!.start <= start && out[p]!.end >= end) continue
    out.push({ text, type: 'url', start, end })
  }
  return out
}

// HARDENING(F07): typographic quote pairs. LLM output routinely uses curly
// quotes; the original scanner only knew the three ASCII delimiters, so a
// fabricated “quotation” was never extracted (→ INDETERMINATE, unflagged).
const QUOTE_CLOSERS: Readonly<Record<string, string>> = {
  '"': '"', "'": "'", '`': '`',
  '“': '”', '‘': '’', '«': '»', '„': '“”', '「': '」', '『': '』', '״': '״',
}

function isHebrewAt(s: string, i: number): boolean {
  const cc = s.charCodeAt(i)
  return cc >= 0x05d0 && cc <= 0x05ea
}

function scanQuotedStrings(s: string): RawEntity[] {
  const out: RawEntity[] = []
  let i = 0
  while (i < s.length) {
    const c = s.charAt(i)
    const closers = QUOTE_CLOSERS[c]
    if (closers === undefined) {
      i++
      continue
    }

    // Apostrophe-in-contraction guard: `'` preceded by a word char (e.g. "I'll")
    // is not a quote opener.
    // HARDENING(F03): word-char tests are Unicode-aware ("José's", "l'été").
    if ((c === "'" || c === '‘') && i > 0 && isWordAt(s, i - 1)) {
      i++
      continue
    }
    // HARDENING(F03): a double quote between two Hebrew letters is the
    // gershayim of an abbreviation (ד"ר, סה"כ, ש"ח), not a quotation mark.
    if ((c === '"' || c === '״') && isHebrewAt(s, i - 1) && isHebrewAt(s, i + 1)) {
      i++
      continue
    }

    let j = i + 1
    while (j < s.length) {
      const d = s.charAt(j)
      if (d === '\\' && j + 1 < s.length) {
        j += 2
        continue
      }
      if (closers.includes(d)) {
        // For single quotes, an apostrophe inside a word (e.g. "don't") is not a
        // closer. Surrounded-by-word-chars → skip.
        if (
          (d === "'" || d === '’') &&
          j > 0 && j + 1 < s.length &&
          isWordAt(s, j - 1) && isWordAt(s, j + 1)
        ) {
          j++
          continue
        }
        if ((d === '"' || d === '״') && isHebrewAt(s, j - 1) && isHebrewAt(s, j + 1)) {
          j++
          continue
        }
        break
      }
      j++
    }
    const start = i
    const end = j < s.length ? j + 1 : s.length
    if (end - start > 2) {
      out.push({ text: s.slice(start, end), type: 'quoted_string', start, end })
    }
    i = end
  }
  return out
}

function scanCitations(s: string): RawEntity[] {
  const out: RawEntity[] = []
  const lower = s.toLowerCase()
  // toLowerCase can change length for a few code points; offsets would drift.
  const src = lower.length === s.length ? lower : s

  for (const phrase of CITATION_PHRASES) {
    let from = 0
    while (from < src.length) {
      const idx = src.indexOf(phrase, from)
      if (idx === -1) break

      // Word boundary before the phrase
      if (idx > 0 && isWordAt(s, idx - 1)) {
        from = idx + 1
        continue
      }

      // Skip leading whitespace after the phrase
      let t = idx + phrase.length
      while (t < s.length && /\s/.test(s.charAt(t))) t++

      // Collect up to 6 tokens, stopping at clause/sentence terminators.
      // HARDENING(F16): also stop after SPAN characters so one citation can
      // never swallow an arbitrarily long whitespace-free blob.
      let tokens = 0
      let inWord = false
      let endIdx = t
      while (endIdx < s.length && endIdx - t < SPAN) {
        if (isCitationStop(s, endIdx)) break
        const ch = s.charAt(endIdx)
        const isSp = /\s/.test(ch)
        if (!isSp && !inWord) {
          tokens++
          if (tokens > 6) break
          inWord = true
        } else if (isSp && inWord) {
          inWord = false
        }
        endIdx++
      }
      while (endIdx > t && /\s/.test(s.charAt(endIdx - 1))) endIdx--

      if (endIdx > t && !genericSource(s.slice(t, endIdx))) {
        out.push({
          text: s.slice(t, endIdx),
          type: 'citation',
          start: t,
          end: endIdx,
        })
      }
      from = idx + phrase.length
    }
  }
  return out
}

// HARDENING(R4-3): "from the KB article", "per the docs", "according to the
// logs": a generic source noun with no title or identifier names no specific
// source, so it is not a citation entity. Kept: a title or id after it
// ("KB article \"Refund policy\"", "the ticket 8830") or a qualifier before
// it ("the Q3 report", "the MDN docs").
const GENERIC_SOURCE: ReadonlySet<string> = new Set([
  'kb', 'knowledge', 'base', 'knowledgebase', 'article', 'articles', 'doc', 'docs', 'documentation',
  'readme', 'changelog', 'runbook', 'playbook', 'ticket', 'tickets', 'pr', 'prs', 'pull', 'request',
  'log', 'logs', 'wiki', 'faq', 'faqs', 'manual', 'guide', 'handbook', 'notes', 'report', 'document',
  'spec', 'specs', 'thread', 'issue', 'page', 'website', 'site', 'output', 'results', 'result',
  'search', 'tool', 'email', 'message', 'conversation', 'transcript', 'policy', 'help', 'center',
  'centre', 'file', 'files', 'data', 'table', 'dashboard', 'api', 'response', 'error', 'trace',
  'stack', 'commit', 'diff', 'release', 'repo', 'repository', 'code', 'codebase', 'source', 'user',
  'customer', 'system', 'context', 'above', 'below', 'previous', 'latest', 'current', 'relevant',
  'same', 'attached', 'linked', 'official', 'internal', 'original', 'support',
])
const SOURCE_LEAD: ReadonlySet<string> = new Set(['the', 'a', 'an', 'this', 'that', 'these', 'those', 'our', 'your', 'my', 'its', 'their'])

function genericSource(text: string): boolean {
  const toks = text.split(/\s+/).filter(t => t !== '')
  let i = 0
  while (i < toks.length && SOURCE_LEAD.has(toks[i]!.toLowerCase())) i++
  let n = 0
  while (i < toks.length) {
    const w = toks[i]!.replace(/[.'\u2019]+$/u, '').toLowerCase()
    if (!GENERIC_SOURCE.has(w)) break
    n++
    i++
  }
  if (n === 0) return false
  if (i === toks.length) return true
  // what follows is a title / id ("8830", "\"Refund policy\"", "KB-1042",
  // "Refunds") or plain prose ("for details", "I see")
  const next = toks[i]!
  return !/\p{Nd}/u.test(next) && !/^["'\u2018\u201C(\[]/u.test(next) && (next === 'I' || !/^\p{Lu}/u.test(next))
}

function isCitationStop(s: string, idx: number): boolean {
  const ch = s.charAt(idx)
  if (ch === ',' || ch === ';' || ch === '!' || ch === '?' || ch === '\n') return true
  if (ch === '.') {
    const prev = idx > 0 ? s.charAt(idx - 1) : ''
    const next = idx + 1 < s.length ? s.charAt(idx + 1) : ''
    const isDecimal = prev >= '0' && prev <= '9' && next >= '0' && next <= '9'
    return !isDecimal
  }
  return false
}

const SLASH_WORDS: ReadonlySet<string> = new Set([
  'and/or', 'either/or', 'he/she', 'his/her', 'him/her', 's/he', 'yes/no',
  'n/a', 'w/o', 'i/o', 'on/off', 'true/false', 'input/output', 'read/write',
  'client/server', 'pass/fail', 'km/h', 'tcp/ip', 'a/b',
])
const DOTTED_WORDS = /^(?:e\.g|i\.e|a\.m|p\.m|u\.s|u\.k|u\.s\.a|u\.n|ph\.d)$/i

function isAsciiWord(c: string): boolean {
  return c !== '' && /[A-Za-z0-9_]/.test(c)
}

// HARDENING(F16): linear replacement for
//   /(?:\.{1,2}\/|\/)[a-zA-Z0-9_\-./]+|\b[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_\-./]+)+/g
// whose second alternative re-scanned "a-a-a-a-…" from every hyphen. Each
// maximal run of path characters is matched once and the start of the path
// inside the run is computed in code (same leftmost-match result).
function scanPaths(s: string, candidates: RawEntity[]): void {
  const runRe = /[a-zA-Z0-9_\-./]+/g
  for (const m of s.matchAll(runRe)) {
    if (m.index === undefined) continue
    const run = m[0]
    const slash = run.indexOf('/')
    if (slash === -1 || slash === run.length - 1) continue
    const dot = slash === 0 ? -1 : run.lastIndexOf('.', slash - 1)
    let p: number
    if (slash === 0) {
      p = 0
    } else if (dot === slash - 1) {
      // "./x" or "../x"
      p = dot >= 1 && run.charAt(dot - 1) === '.' ? dot - 1 : dot
    } else {
      p = dot + 1
      while (p < slash && !isAsciiWord(run.charAt(p))) p++
    }
    let text = run.slice(p)
    // HARDENING(F11): a sentence-final period is not part of the path
    // ("…in src/app." / "due 3/4/2026."), and purely numeric slash forms
    // (fractions, dates) are not identifiers — dates are handled by scanDates.
    while (text.length > 1 && text.endsWith('.')) text = text.slice(0, -1)
    if (/^\d+(?:\/\d+)+$/.test(text)) continue
    if (text.length < 2 || text === '/') continue
    // HARDENING(F14): everyday slash words are not file paths.
    if (SLASH_WORDS.has(text.toLowerCase())) continue
    const start = m.index + p
    candidates.push({ text, type: 'identifier', start, end: start + text.length })
  }
}

// HARDENING(F25): alphanumeric codes (order ids, commit hashes, ticket keys):
// "ORD12345", "a1b2c3d4". The original extracted only the digit runs inside
// them ("2", "3", "4") and matched those as raw substrings.
function scanCodes(s: string, candidates: RawEntity[]): void {
  const tokRe = /[A-Za-z0-9_]+/g
  for (const m of s.matchAll(tokRe)) {
    if (m.index === undefined) continue
    const t = m[0]
    if (t.length < 3 || t.length > SPAN) continue
    if (isWordAt(s, m.index - 1) || isWordAt(s, m.index + t.length)) continue
    let digits = 0
    let letters = 0
    for (let k = 0; k < t.length; k++) {
      const cc = t.charCodeAt(k)
      if (cc >= 48 && cc <= 57) digits++
      else if (cc !== 95) letters++
    }
    if (digits < 2 || letters < 1) continue
    if (/^\d+[A-Za-z]+$/.test(t)) continue // number with glued unit: 500mg, 4th, 10x
    if (/^(?:FY\d{2,4}|Q[1-4])$/.test(t)) continue // fiscal forms are dates
    if (multiplierAt(s, m.index + 1, t.length - 1)) continue // HARDENING(R4-5): "x12" is 12 times
    candidates.push({ text: t, type: 'identifier', start: m.index, end: m.index + t.length })
  }
  // HARDENING(R-H3): "ORD-5000", "INV-1001", "INC-2291": one id, compared as
  // text (the number scanner no longer reads the digits as a standalone 5000).
  for (const m of s.matchAll(/(?<![\p{L}\p{N}_-])\p{L}[\p{L}\p{N}]{0,15}-\d{1,24}(?![\p{L}\p{N}_-])/gu)) {
    candidates.push({ text: m[0], type: 'identifier', start: m.index, end: m.index + m[0].length })
  }
}

// HARDENING(F16): identifier head. The original `\\b[a-zA-Z_$][\\w$]*` could
// start at every `$`/digit boundary of "$1$1$1…" and run to the end of the
// text each time (>20 s on 200 KB). A look-behind pins the start to a real
// token start and the length is bounded.
const ID_START = `(?<![\\w$])[a-zA-Z_$][\\w$]{0,${SPAN}}`

function scanIdentifiers(s: string): RawEntity[] {
  const candidates: RawEntity[] = []
  const push = (re: RegExp): void => {
    for (const m of s.matchAll(re)) {
      if (m.index === undefined) continue
      // HARDENING(F14): "e.g." / "i.e." / "U.S." are abbreviations, not
      // dotted identifiers.
      if (DOTTED_WORDS.test(m[0])) continue
      candidates.push({ text: m[0], type: 'identifier', start: m.index, end: m.index + m[0].length })
    }
  }

  // Brace interpolation: ${...} or {ident} or {ident.path}
  push(new RegExp(`\\$\\{[^}]{1,${SPAN}}\\}|\\{[a-zA-Z_$][\\w$.]{0,${SPAN}}\\}`, 'g'))
  // Dotted access (optionally with a call): foo.bar, foo.bar.baz(args)
  push(new RegExp(`${ID_START}(?:\\.[a-zA-Z_$][\\w$]{0,${SPAN}})+(?:\\([^)]{0,${SPAN}}\\))?`, 'g'))
  // Generic syntax: Map<K, V>, Array<int>
  push(new RegExp(`(?<![\\w$])[A-Z][a-zA-Z0-9_$]{0,${SPAN}}<[^<>]{1,${SPAN}}>`, 'g'))
  // Bracketed access: arr[0], dict["k"], users[i].email
  push(new RegExp(`${ID_START}(?:\\[[^\\]]{1,${SPAN}}\\])+(?:\\.[a-zA-Z_$][\\w$]{0,${SPAN}})*`, 'g'))
  // Slash-paths: src/lib/util.ts, /api/v1/users, ./relative/path.py
  scanPaths(s, candidates)
  // Function call: foo(args)
  push(new RegExp(`${ID_START}\\([^)]{0,${SPAN}}\\)`, 'g'))
  // snake_case
  push(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g)
  // camelCase / PascalCase with at least one internal upper→lower transition
  push(/\b[a-z][a-z0-9]*(?:[A-Z][a-z0-9]+)+\b/g)
  scanCodes(s, candidates)
  // version tags: v2.3.1
  push(/\bv\d{1,6}(?:\.\d{1,6}){1,6}\b/gi)

  return candidates.filter(c => c.end - c.start >= 2)
}

// ────────────────────────────────────────────────────────────────────────────
// Dates
// ────────────────────────────────────────────────────────────────────────────

const MONTH_SRC =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const MONTH_PREFIXES: ReadonlyArray<string> = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function monthIndex(name: string): number {
  const p = name.toLowerCase().slice(0, 3)
  return MONTH_PREFIXES.indexOf(p) + 1
}

function validMD(m: number, d: number): boolean {
  return m >= 1 && m <= 12 && d >= 1 && d <= 31
}

function fullYear(y: string): number {
  if (y.length === 4) return parseInt(y, 10)
  if (y.length === 2) {
    const n = parseInt(y, 10)
    return n >= 70 ? 1900 + n : 2000 + n
  }
  return NaN
}

// HARDENING(F11): every calendar date gets canonical keys ({y, m, d}; y null
// when the text has no year) so that "3/4/2026", "March 4, 2026",
// "4 March 2026", "March 4th, 2026" and "2026-03-04" compare equal whichever
// side wrote which. The same scanner runs over the output and the context.
// `ci` makes month names / fiscal forms case-insensitive (the lenient context
// view is lowercased).
export function scanDates(s: string, ci = false): DateToken[] {
  const out: DateToken[] = []
  const flags = ci ? 'gi' : 'g'
  const add = (m: RegExpExecArray, keys: DateKey[]): void => {
    out.push({ text: m[0], type: 'date', start: m.index, end: m.index + m[0].length, keys })
  }

  for (const m of s.matchAll(/\b(\d{4})-(\d{2})-(\d{2})(?=T\d{2}|\b)/gi)) {
    // HARDENING(L4-2): '2026-03-09T11:42' is that date too ('9T' is not a word boundary)
    const mo = parseInt(m[2]!, 10)
    const d = parseInt(m[3]!, 10)
    add(m, validMD(mo, d) ? [{ y: parseInt(m[1]!, 10), m: mo, d }] : [])
  }
  for (const m of s.matchAll(new RegExp('\\b\\d{4}-Q[1-4]\\b', flags))) add(m, [])
  for (const m of s.matchAll(new RegExp('\\bQ[1-4](?:\\s{1,4}\\d{4})?\\b', flags))) add(m, [])
  for (const m of s.matchAll(new RegExp('\\bFY\\d{2,4}\\b', flags))) add(m, [])

  // Month D[st|nd|rd|th][,] [YYYY]
  const mdy = new RegExp(`\\b(${MONTH_SRC})\\s{1,4}(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s{1,4}(\\d{4}))?\\b`, 'gi')
  for (const m of s.matchAll(mdy)) {
    const mo = monthIndex(m[1]!)
    const d = parseInt(m[2]!, 10)
    add(m, validMD(mo, d) ? [{ y: m[3] !== undefined ? parseInt(m[3], 10) : null, m: mo, d }] : [])
  }
  // D[st|nd|rd|th] [of] Month[,] [YYYY]   (day-first locales)
  const dmy = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s{1,4}(?:of\\s{1,4})?(${MONTH_SRC})(?:,?\\s{1,4}(\\d{4}))?\\b`, 'gi')
  for (const m of s.matchAll(dmy)) {
    // in cased text the month must be capitalised ("these 3 may fail" is not May 3)
    if (!ci && !isUpperU(m[2]!.charAt(0))) continue
    const mo = monthIndex(m[2]!)
    const d = parseInt(m[1]!, 10)
    add(m, validMD(mo, d) ? [{ y: m[3] !== undefined ? parseInt(m[3], 10) : null, m: mo, d }] : [])
  }
  // a/b/yy[yy] and a.b.yyyy — both month-first and day-first readings are kept
  for (const m of s.matchAll(/(?<![\d./])(\d{1,2})([/.])(\d{1,2})\2(\d{4}|\d{2})(?![\d/]|\.\d)/g)) {
    if (m[2] === '.' && m[4]!.length !== 4) continue // "1.2.34" is a version, not a date
    const a = parseInt(m[1]!, 10)
    const b = parseInt(m[3]!, 10)
    const y = fullYear(m[4]!)
    const keys: DateKey[] = []
    // HARDENING(R-M3): each reading is tagged so `dateOrder` can pick one.
    if (a === b) keys.push({ y, m: a, d: b })
    else {
      if (validMD(a, b)) keys.push({ y, m: a, d: b, order: 'mdy' })
      if (validMD(b, a)) keys.push({ y, m: b, d: a, order: 'dmy' })
    }
    add(m, keys)
  }
  for (const m of s.matchAll(/\b\d{1,12}\s{1,4}(?:days?|weeks?|months?|years?|hours?|minutes?|seconds?)(?:\s{1,4}ago)?\b/gi)) add(m, [])
  return out
}

// ────────────────────────────────────────────────────────────────────────────
// Numbers
// ────────────────────────────────────────────────────────────────────────────

const CURRENCY = '$€£¥₪₽₹'
const MULT_WORDS: ReadonlyMap<string, number> = new Map([
  ['thousand', 3], ['million', 6], ['billion', 9], ['trillion', 12], ['mn', 6], ['bn', 9],
  ['אלף', 3], ['מיליון', 6], ['מליון', 6], ['מיליארד', 9],
])
const PERCENT_WORDS: ReadonlySet<string> = new Set(['percent', 'pct', 'אחוז', 'אחוזים'])

function suffixExp(c: string): number {
  switch (c.toLowerCase()) {
    case 'k': return 3
    case 'm': return 6
    case 'b': return 9
    case 't': return 12
    default: return 0
  }
}

// Exact decimal canonical form of  <int>.<frac> × 10^exp  — string arithmetic
// only, so 23-digit ids never collapse through floating point.
function canonKey(neg: boolean, int: string, frac: string, exp: number): string {
  const hadScale = frac !== '' || exp > 0
  const digits = int + frac
  const point = int.length + exp
  let i: string
  let f: string
  if (point >= digits.length) {
    i = digits + '0'.repeat(point - digits.length)
    f = ''
  } else {
    i = digits.slice(0, point)
    f = digits.slice(point)
  }
  f = f.replace(/0+$/, '')
  // leading zeros are significant for plain integers ("02134" is not "2134")
  if (hadScale) i = i.replace(/^0+(?=\d)/, '')
  return (neg ? '-' : '') + i + (f !== '' ? '.' + f : '')
}

const LETTERS_AT = /\p{L}{1,40}/uy

function wordAt(s: string, i: number): string {
  LETTERS_AT.lastIndex = i
  const m = LETTERS_AT.exec(s)
  if (!m) return ''
  return isWordAt(s, i + m[0].length) ? '' : m[0]
}

// HARDENING(F02/F09/F16/F24): single-pass number tokenizer shared by the output
// extractor and the context index. It replaces five independent regexes:
//   - the currency regex `\d{1,3}(?:,\d{3})*` truncated "$5000" to "$500"
//     (so a refund of $5000 was grounded by a "$500" limit);
//   - percent/unit/plain regexes restarted inside every digit run (quadratic);
//   - "4.2 million" lost its multiplier ("$4.2 billion" grounded by "$4.2M").
// Each token carries a canonical decimal `key` so lookups compare VALUES:
// "$4.2M" == "4,200,000" == "4.2 million"; "1200" == "$1,200.00".
// `forIndex`: scanning a context view — keep every token (no unit capture, no
// lone-0/1 or list-marker skipping) so the value index is complete.
export function scanNumberTokens(s: string, forIndex: boolean): NumberToken[] {
  const out: NumberToken[] = []
  // HARDENING(R-H3): phone-number and ISO-date shapes are not standalone
  // numbers ("$555" was grounded by "555-0100", "$2,026" by "2026-03-04").
  const phones = spansOf(s, PHONE_RE)
  const isoDates = spansOf(s, ISO_DATE_RE)
  let pi = 0
  let di = 0
  let lastPhone = -1
  const headRe = /\d+/g
  let m: RegExpExecArray | null
  while ((m = headRe.exec(s)) !== null) {
    const start0 = m.index
    // a digit run glued to a preceding letter/underscore is part of a word or
    // code ("abc123", "v2") — scanCodes handles those.
    // HARDENING(R4-5): ... except a multiplier "x4" ("OOMKilled x4" is "4
    // times"; "4x" and "\u{00D7}4" already read as 4).
    if (isWordAt(s, start0 - 1) && !multiplierAt(s, start0, m[0].length)) {
      // also skip its dotted tail so "v2.3.1" does not yield a stray "3.1"
      let e = start0 + m[0].length
      while (s.charAt(e) === '.' && isDigit(s, e + 1)) {
        e++
        while (isDigit(s, e)) e++
      }
      headRe.lastIndex = e
      continue
    }
    // HARDENING(R-H3): digits glued to "LETTERS-" are an id ("ORD-5000",
    // "INV-1001"), not the number 5000 — scanCodes emits the whole id.
    // HARDENING(R3-4): ... except a clock range "9am-5pm".
    if (s.charAt(start0 - 1) === '-' && isLetterAt(s, start0 - 2) && !AMPM_DASH_RE.test(s.slice(Math.max(0, start0 - 6), start0))) {
      headRe.lastIndex = start0 + m[0].length
      continue
    }
    while (pi < phones.length && phones[pi]![1] <= start0) pi++
    if (pi < phones.length && phones[pi]![0] <= start0) {
      const ph = phones[pi]!
      headRe.lastIndex = Math.max(headRe.lastIndex, ph[1])
      if (!forIndex && lastPhone !== pi) {
        lastPhone = pi
        // an exact-text entity (key null, like a version or an IP)
        // HARDENING(R3-5): ... compared by its canonical digits
        const text = s.slice(ph[0], ph[1])
        const pc = phoneCanon(text)
        out.push({ text, type: 'number', start: ph[0], end: ph[1], key: null, percent: false, unit: false, phone: pc.national, phoneCc: pc.cc })
      }
      continue
    }
    while (di < isoDates.length && isoDates[di]![1] <= start0) di++
    const inIso = di < isoDates.length && isoDates[di]![0] <= start0
    // Thousands groups are attached by hand, one ",ddd" at a time and only
    // while well-formed, so "$5000" stays 5000, "1,234,567" is one number and
    // a malformed "1,2345" / "2019,2020" is never glued together. (A greedy
    // `[\d,]*` here re-scanned comma runs from every group: quadratic.)
    let raw = m[0]
    // HARDENING(R4-2): a date followed by a comma is a cell boundary, not a
    // thousands group: "2026-09-28,412" / "9/28/26,412" (CSV rows) read the
    // day as "28,412" and swallowed the cell value 412.
    const dateTail = inIso || (s.charAt(start0 - 1) === '/' && isDigit(s, start0 - 2))
    if (raw.length <= 3 && !dateTail) {
      let e = start0 + raw.length
      while (s.charAt(e) === ',' && isDigit(s, e + 1) && isDigit(s, e + 2) && isDigit(s, e + 3) && !isDigit(s, e + 4)) e += 4
      raw = s.slice(start0, e)
    }
    let end = start0 + raw.length
    const int = raw.replace(/,/g, '')
    if (inIso) {
      // HARDENING(R-H3): only the year of an ISO date is indexed, and only as
      // a bare year (see `iso`); month / day parts are not numbers.
      headRe.lastIndex = end
      if (forIndex && start0 === isoDates[di]![0]) {
        out.push({ text: raw, type: 'number', start: start0, end, key: canonKey(false, int, '', 0), percent: false, unit: false, iso: true })
      }
      continue
    }
    let frac = ''
    let exact = false // true → not a single decimal value (version, IP)
    if (s.charAt(end) === '.' && isDigit(s, end + 1)) {
      let e = end + 1
      while (isDigit(s, e)) e++
      frac = s.slice(end + 1, e)
      end = e
      while (s.charAt(end) === '.' && isDigit(s, end + 1)) {
        exact = true
        end++
        while (isDigit(s, end)) end++
      }
    }
    headRe.lastIndex = end

    // sign: only when the '-' / '+' is not itself glued to a word ("10-20")
    let start = start0
    let neg = false
    let cur = ''
    // HARDENING(R3-11): "C$4,200" is CAD, not USD: the letters glued before a
    // "$" name the dollar (C/CA, A/AU, NZ, HK, S, MX, R, US).
    const dollarPrefix = (): void => {
      if (s.charAt(start) !== '$') return
      for (const n of [2, 1]) {
        const p = s.slice(start - n, start)
        if (p.length !== n || !/^[A-Za-z]+$/.test(p) || isWordAt(s, start - n - 1)) continue
        const code = DOLLAR_PREFIX[p.toUpperCase()]
        if (code !== undefined) {
          cur = code
          start -= n
          return
        }
      }
    }
    const stepCurrency = (): void => {
      if (start > 0 && CURRENCY.includes(s.charAt(start - 1))) {
        cur = CURRENCY_CODE[s.charAt(start - 1)] ?? ''
        start--
        dollarPrefix()
      } else if (start > 1 && s.charAt(start - 1) === ' ' && CURRENCY.includes(s.charAt(start - 2))) {
        cur = CURRENCY_CODE[s.charAt(start - 2)] ?? ''
        start -= 2
        dollarPrefix()
      } else {
        // HARDENING(R-H3): ISO code before the amount: "USD 4,200", "EUR 1234.56"
        const code = codeBefore(s, start)
        if (code !== '') {
          cur = CURRENCY_CODE[code.toLowerCase()]!
          start -= code.length + 1
        }
      }
    }
    stepCurrency()
    if (start > 0 && (s.charAt(start - 1) === '-' || s.charAt(start - 1) === '+') &&
      !isWordAt(s, start - 2) && s.charAt(start - 2) !== ')') {
      neg = s.charAt(start - 1) === '-'
      start--
      if (cur === '') stepCurrency()
    }

    let exp = 0
    let percent = false
    let mu = ''
    if (!exact) {
      const c = s.charAt(end)
      if (c === '%') {
        percent = true
        end++
      } else if (suffixExp(c) > 0 && !isWordAt(s, end + 1)) {
        exp = suffixExp(c)
        end++
      } else if (CURRENCY.includes(c) && c !== '') {
        cur = CURRENCY_CODE[c] ?? ''
        end++
      } else if (c === ' ') {
        const w = wordAt(s, end + 1).toLowerCase()
        if (w !== '' && MULT_WORDS.has(w)) {
          exp = MULT_WORDS.get(w)!
          end += 1 + w.length
        } else if (PERCENT_WORDS.has(w)) {
          percent = true
          end += 1 + w.length
        } else if (cur === '' && CURRENCY_CODE[w] !== undefined && w.length === 3) {
          cur = CURRENCY_CODE[w]!
          end += 1 + w.length
        } else if (cur === '') {
          // HARDENING(R3-7): spelled currency: "4,200 euros", "500 shekels",
          // "80 pounds sterling", "4,200 Canadian dollars".
          const cw = currencyWordAt(s, end + 1)
          if (cw !== null) {
            cur = cw.code
            end = cw.end
          }
        }
      }
      // HARDENING(R-M2): a measurement unit is part of the value ("5 mg" is
      // not "5 g"; "500mg" is not "500mcg"; "25 basis points" is not "25%").
      if (!percent && cur === '' && exp === 0) {
        const u = measureUnitAt(s, end)
        if (u !== null) {
          mu = u.unit
          end = u.end
        }
      }
    }

    // Lone 0 / 1 are too noisy (kept when they carry a currency, %, or unit).
    const lone = !exact && frac === '' && (int === '0' || int === '1')
    const decorated = cur !== '' || percent || exp > 0 || mu !== ''

    // Unit word: "47 customers", "3 days". Captured into the span for display
    // only — the lookup compares the value. Function words are not units
    // ("47 and", "3.5 today" used to be extracted as such).
    let unit = false
    if (!exact && !forIndex && !percent && exp === 0 && mu === '') {
      let u = end
      while (u < s.length && u - end < 4 && /\s/.test(s.charAt(u))) u++
      if (u > end) {
        const w = wordAt(s, u)
        const lw = w.toLowerCase()
        if (w.length >= 2 && !DEFAULT_STOPWORDS.has(lw) && !FUNCTION_WORDS.has(lw) && !NOT_UNITS.has(lw) && !isUncasedStop(w) && CURRENCY_CODE[lw] === undefined) {
          unit = true
          end = u + w.length
        }
      }
    }

    // Dropped after range marking: a lone "1" in "1-2 days" is a range end.
    const drop = !forIndex && ((lone && !decorated && !unit) ||
      // HARDENING(F14): Markdown / plain list markers ("2. Second step") are
      // not claims.
      (!decorated && !unit && frac === '' && isListMarker(s, start0, start0 + raw.length)))

    const key = exact ? null : canonKey(neg, int, frac, exp)
    const tok: NumberToken = { text: s.slice(start, end), type: 'number', start, end, key, percent, unit }
    if (cur !== '') tok.cur = cur
    if (mu !== '') tok.mu = mu
    if (drop) tok.drop = true
    // HARDENING(R3-4): "up to 5", "at least 18", "the maximum group size is
    // 12": a lone number carrying a bound word may match that end of a range.
    if (!forIndex && !exact && !percent) { // output side only (context ranges are matched by key)
      const before = s.slice(Math.max(0, start - 48), start)
      if (BOUND_HI_RE.test(before)) tok.bound = 'hi'
      else if (BOUND_LO_RE.test(before)) tok.bound = 'lo'
      if (!forIndex && frac === '' && !decorated && !neg && ID_NOUN_RE.test(before)) tok.idTail = true
    }
    out.push(tok)
  }
  markRanges(s, out)
  // HARDENING(R4-2): a year-month table cell ("| 2026-01 | 61.20 |") also
  // indexes its year, like an ISO date ("Average order value, 2026").
  if (forIndex) {
    for (const [a, b] of spansOf(s, YEAR_MONTH_RE)) {
      const y = s.slice(a, a + 4)
      out.push({ text: y, type: 'number', start: a, end: b, key: canonKey(false, y, '', 0), percent: false, unit: false, iso: true })
    }
  }
  return out.some(t => t.drop === true) ? out.filter(t => t.drop !== true || t.range !== undefined) : out
}

// HARDENING(R-M2): "10-20", "10–20", "7 to 12": both ends carry the range, and
// a range end only matches the same range ("20 days" is not "10-20 days").
function markRanges(s: string, toks: NumberToken[]): void {
  for (let i = 0; i + 1 < toks.length; i++) {
    const a = toks[i]!
    const b = toks[i + 1]!
    if (a.key === null || b.key === null || a.key === undefined || b.key === undefined) continue
    if (s.charAt(a.start - 1) === ':' || s.charAt(b.end) === ':') continue // times: 10:00 to 15:00
    if (a.end > b.start) continue
    let between = s.slice(a.end, b.start)
    let bKey = b.key
    if (/^\s+$/.test(between) && b.text.charAt(0) === '-' && bKey.startsWith('-')) {
      // "10 - 20": the hyphen was read as b's sign
      between = ' - '
      bKey = bKey.slice(1)
    }
    // HARDENING(R3-4): "between 5 and 10" is the range 5-10.
    if (!RANGE_SEP_RE.test(between) &&
      !(AND_SEP_RE.test(between) && BETWEEN_RE.test(s.slice(Math.max(0, a.start - 12), a.start)))) continue
    const range = `${a.key}..${bKey}`
    a.range = range
    b.range = range
    if (bKey !== b.key) b.key = bKey
    i++
  }
}

const RANGE_SEP_RE = /^(?:\s{0,2}[-\u{2013}\u{2014}]\s{0,2}|\s{1,3}to\s{1,3})$/iu
const AND_SEP_RE = /^\s{1,3}and\s{1,3}$/i
const BETWEEN_RE = /\bbetween\s{1,3}$/i
const AMPM_DASH_RE = /\d[ \t]?[ap]m-$/i
// HARDENING(R3-4): bound words right before a number (or, for maximum /
// minimum, a short noun phrase and "is" / "of" / ":" in between).
const BOUND_HI_RE = /(?:\bup[ \t]{1,3}to|\bat[ \t]{1,3}most|\bno[ \t]{1,3}more[ \t]{1,3}than|\bnot[ \t]{1,3}more[ \t]{1,3}than|\bmax(?:imum)?\.?(?:[ \t]{1,3}of)?|\bmax(?:imum)?(?:[ \t]{1,3}\p{L}{1,20}){1,3}(?:[ \t]{1,3}(?:is|of|was|are)|[ \t]{0,3}[:=]))[ \t]{1,3}$/iu
const BOUND_LO_RE = /(?:\bat[ \t]{1,3}least|\bno[ \t]{1,3}(?:fewer|less)[ \t]{1,3}than|\bnot[ \t]{1,3}(?:fewer|less)[ \t]{1,3}than|\bmin(?:imum)?\.?(?:[ \t]{1,3}of)?|\bmin(?:imum)?(?:[ \t]{1,3}\p{L}{1,20}){1,3}(?:[ \t]{1,3}(?:is|of|was|are)|[ \t]{0,3}[:=]))[ \t]{1,3}$/iu

// HARDENING(R-H3): bounded, non-nested patterns (linear).
const PHONE_RE = /(?<![\w+-])(?:\+\d{1,3}[ .-]?)?(?:\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4}(?![\w-])|(?<![\w-])\d{3}-\d{4}(?![\w-])/g
const ISO_DATE_RE = /(?<![\w-])\d{4}-\d{2}-\d{2}(?![\w-])/g
// HARDENING(R4-2): a year-month cell, 1900-01 .. 2099-12.
const YEAR_MONTH_RE = /(?<![\w-])(?:19|20)\d{2}-(?:0[1-9]|1[0-2])(?![\w-])/g

// HARDENING(R3-5): a phone number as digits: the national part and the
// country code ('' when not written). "(212) 555-0100", "212.555.0100" and
// "+1-212-555-0100" all have the national part 2125550100.
export function phoneCanon(text: string): { national: string; cc: string } {
  const m = /^\+(\d{1,3})[ .-]?/.exec(text)
  const cc = m ? m[1]! : ''
  const national = (m ? text.slice(m[0].length) : text).replace(/\D/g, '')
  return { national, cc }
}

export interface PhoneSpan { start: number; end: number; national: string; cc: string }

// HARDENING(R3-5/R3-12): phone numbers in a context view, for the phone index.
export function scanPhones(s: string): PhoneSpan[] {
  return spansOf(s, PHONE_RE).map(([a, b]) => ({ start: a, end: b, ...phoneCanon(s.slice(a, b)) }))
}

// HARDENING(R3-10/R3-12): "ORD-5000"-shaped ids in a context view, with the
// boundaries the token-aligned text search applies, for the id index.
const ID_SCAN_RE = /(?<![\p{L}\p{N}_])\p{L}[\p{L}\p{N}]{0,15}-(\d{1,24})(?![\p{L}\p{N}_]|[.,]\d)/gu
export const ID_SHAPE_RE = /^\p{L}[\p{L}\p{N}]{0,15}-\d{1,24}$/u

export function scanIds(s: string): Array<{ start: number; end: number; text: string; digits: string }> {
  const out: Array<{ start: number; end: number; text: string; digits: string }> = []
  if (!/\d/.test(s)) return out
  for (const m of s.matchAll(ID_SCAN_RE)) out.push({ start: m.index, end: m.index + m[0].length, text: m[0], digits: m[1]! })
  return out
}

// HARDENING(R3-10): "Order 5000", "Ticket #2291": a bare number named by an
// id noun (or written after "#") may match the numeric tail of an id.
const ID_NOUN_RE = /(?:\b(?:order|ticket|case|invoice|issue|pr|incident|request|ref|po)(?:[ \t]{1,3}(?:no\.?|number|id))?[ \t]{1,3}#?|#)$/i

function spansOf(s: string, re: RegExp): Array<[number, number]> {
  const out: Array<[number, number]> = []
  if (!/\d/.test(s)) return out
  for (const m of s.matchAll(re)) out.push([m.index, m.index + m[0].length])
  return out
}

function isLetterAt(s: string, i: number): boolean {
  if (i < 0) return false
  const cc = s.charCodeAt(i)
  if (cc < 128) return (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122)
  return /\p{L}/u.test(s.charAt(i))
}

// HARDENING(R-H3): currency symbol / ISO code → canonical code. "$" is read as
// USD; a currency-bearing output never matches a different currency.
const CURRENCY_CODE: Readonly<Record<string, string>> = {
  '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₪': 'ILS', '₽': 'RUB', '₹': 'INR',
  usd: 'USD', eur: 'EUR', gbp: 'GBP', jpy: 'JPY', ils: 'ILS', nis: 'ILS', rub: 'RUB',
  inr: 'INR', cad: 'CAD', aud: 'AUD', chf: 'CHF', cny: 'CNY',
  // HARDENING(R3-11): the codes the dollar prefixes map to
  nzd: 'NZD', hkd: 'HKD', sgd: 'SGD', mxn: 'MXN', brl: 'BRL',
}

// HARDENING(R3-11): dollar prefixes → their own currency code.
const DOLLAR_PREFIX: Readonly<Record<string, string>> = {
  C: 'CAD', CA: 'CAD', A: 'AUD', AU: 'AUD', NZ: 'NZD', HK: 'HKD', S: 'SGD', MX: 'MXN', R: 'BRL', US: 'USD',
}

// HARDENING(R3-7): currency words after an amount, mapped to the same codes as
// the symbols. "pound(s)" alone is a weight; "pounds sterling" is GBP.
const CURRENCY_WORDS: ReadonlyMap<string, string> = new Map([
  ['dollar', 'USD'], ['dollars', 'USD'], ['euro', 'EUR'], ['euros', 'EUR'], ['shekel', 'ILS'], ['shekels', 'ILS'],
  ['yen', 'JPY'], ['rupee', 'INR'], ['rupees', 'INR'], ['franc', 'CHF'], ['francs', 'CHF'],
])
const DOLLAR_NATION: ReadonlyMap<string, string> = new Map([
  ['us', 'USD'], ['canadian', 'CAD'], ['australian', 'AUD'], ['singapore', 'SGD'], ['hk', 'HKD'],
])
const WORD2_AT = /(\p{L}{1,12})(?:[ \t](\p{L}{1,12}))?/uy

function currencyWordAt(s: string, i: number): { code: string; end: number } | null {
  WORD2_AT.lastIndex = i
  const m = WORD2_AT.exec(s)
  if (!m) return null
  const w1 = m[1]!.toLowerCase()
  const w2 = m[2]?.toLowerCase()
  const e1 = i + m[1]!.length
  if (isWordAt(s, e1)) return null
  if ((w1 === 'pound' || w1 === 'pounds') && w2 === 'sterling' && !isWordAt(s, i + m[0].length)) return { code: 'GBP', end: i + m[0].length }
  if (DOLLAR_NATION.has(w1) && (w2 === 'dollar' || w2 === 'dollars') && !isWordAt(s, i + m[0].length)) {
    return { code: DOLLAR_NATION.get(w1)!, end: i + m[0].length }
  }
  const code = CURRENCY_WORDS.get(w1)
  return code !== undefined ? { code, end: e1 } : null
}

function codeBefore(s: string, start: number): string {
  if (start < 4 || s.charAt(start - 1) !== ' ') return ''
  const w = s.slice(start - 4, start - 1)
  if (!/^[A-Za-z]{3}$/.test(w) || isWordAt(s, start - 5)) return ''
  return CURRENCY_CODE[w.toLowerCase()] !== undefined ? w : ''
}

// HARDENING(R-M2): closed list of measurement units → canonical unit.
const MEASURE_UNITS: ReadonlyMap<string, string> = new Map([
  ['mg', 'mg'], ['g', 'g'], ['kg', 'kg'], ['mcg', 'mcg'], ['µg', 'mcg'], ['μg', 'mcg'], ['ug', 'mcg'],
  ['lb', 'lb'], ['lbs', 'lb'], ['oz', 'oz'], ['ml', 'ml'], ['l', 'l'],
  ['km', 'km'], ['m', 'm'], ['cm', 'cm'], ['mm', 'mm'], ['mi', 'mi'], ['ft', 'ft'], ['in', 'in'],
  ['ms', 'ms'], ['s', 's'], ['sec', 's'], ['secs', 's'], ['second', 's'], ['seconds', 's'],
  ['min', 'min'], ['mins', 'min'], ['minute', 'min'], ['minutes', 'min'],
  ['h', 'h'], ['hr', 'h'], ['hrs', 'h'], ['hour', 'h'], ['hours', 'h'],
  ['day', 'd'], ['days', 'd'], ['week', 'wk'], ['weeks', 'wk'], ['month', 'mo'], ['months', 'mo'],
  ['year', 'yr'], ['years', 'yr'], ['bp', 'bps'], ['bps', 'bps'],
  ['kb', 'kb'], ['mb', 'mb'], ['gb', 'gb'], ['tb', 'tb'], ['kwh', 'kwh'],
  // HARDENING(R3-4): clock suffixes, so "9am-5pm" is a range and 3am is not 3pm
  ['am', 'am'], ['pm', 'pm'],
  // HARDENING(R3-7): spelled-out units map to the same canonical keys
  // ("5 grams" is not "5 mg"; "80 pounds" is not "80 kg").
  ['gram', 'g'], ['grams', 'g'], ['gramme', 'g'], ['grammes', 'g'],
  ['milligram', 'mg'], ['milligrams', 'mg'], ['microgram', 'mcg'], ['micrograms', 'mcg'],
  ['kilogram', 'kg'], ['kilograms', 'kg'], ['kilo', 'kg'], ['kilos', 'kg'],
  ['litre', 'l'], ['litres', 'l'], ['liter', 'l'], ['liters', 'l'],
  ['millilitre', 'ml'], ['millilitres', 'ml'], ['milliliter', 'ml'], ['milliliters', 'ml'],
  ['metre', 'm'], ['metres', 'm'], ['meter', 'm'], ['meters', 'm'],
  ['kilometre', 'km'], ['kilometres', 'km'], ['kilometer', 'km'], ['kilometers', 'km'],
  ['centimetre', 'cm'], ['centimetres', 'cm'], ['centimeter', 'cm'], ['centimeters', 'cm'],
  ['millimetre', 'mm'], ['millimetres', 'mm'], ['millimeter', 'mm'], ['millimeters', 'mm'],
  ['mile', 'mi'], ['miles', 'mi'], ['pound', 'lb'], ['pounds', 'lb'], ['ounce', 'oz'], ['ounces', 'oz'],
  ['inch', 'in'], ['inches', 'in'], ['foot', 'ft'], ['feet', 'ft'],
  ['millisecond', 'ms'], ['milliseconds', 'ms'], ['msec', 'ms'],
  ['kilobyte', 'kb'], ['kilobytes', 'kb'], ['megabyte', 'mb'], ['megabytes', 'mb'],
  ['gigabyte', 'gb'], ['gigabytes', 'gb'], ['terabyte', 'tb'], ['terabytes', 'tb'],
])
// written glued only: "5in" is inches, "5 in the box" is not
const GLUED_ONLY: ReadonlySet<string> = new Set(['in'])
const UNIT_WORD_AT = /[\p{L}µ]{1,12}/uy

function measureUnitAt(s: string, end: number): { unit: string; end: number } | null {
  let u = end
  while (u < s.length && u - end < 2 && (s.charAt(u) === ' ' || s.charAt(u) === '\t')) u++
  const glued = u === end
  // degrees: "20°C", "20 °F"
  if (s.charAt(u) === '°' && /[cfCF]/.test(s.charAt(u + 1)) && !isWordAt(s, u + 2)) {
    return { unit: '°' + s.charAt(u + 1).toLowerCase(), end: u + 2 }
  }
  UNIT_WORD_AT.lastIndex = u
  const m = UNIT_WORD_AT.exec(s)
  if (!m || isWordAt(s, u + m[0].length)) return null
  const w = m[0].toLowerCase()
  if (w === 'basis') {
    const rest = /^\s{1,3}points?\b/i.exec(s.slice(u + 5, u + 16))
    return rest ? { unit: 'bps', end: u + 5 + rest[0].length } : null
  }
  const unit = MEASURE_UNITS.get(w)
  if (unit === undefined) return null
  if (GLUED_ONLY.has(w) && !glued) return null
  // a one-letter spaced unit must not start a sentence-like word sequence
  // ("5 s" yes; "5 m." yes) — guaranteed by the boundary test above
  return { unit, end: u + m[0].length }
}

// HARDENING(F21): spelled-out numbers. "forty-seven thousand" carried no
// extractable entity, so an agent could launder any figure past the gate by
// writing it in words. English cardinals are parsed to the same canonical key
// as digits, on both sides. Bare small cardinals ("one" … "twelve") are left
// alone — they are ordinary prose far more often than they are data.
const NUM_UNITS: ReadonlyMap<string, number> = new Map([
  ['zero', 0], ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6],
  ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10], ['eleven', 11], ['twelve', 12],
  ['thirteen', 13], ['fourteen', 14], ['fifteen', 15], ['sixteen', 16], ['seventeen', 17],
  ['eighteen', 18], ['nineteen', 19],
])
const NUM_TENS: ReadonlyMap<string, number> = new Map([
  ['twenty', 20], ['thirty', 30], ['forty', 40], ['fifty', 50], ['sixty', 60],
  ['seventy', 70], ['eighty', 80], ['ninety', 90],
])
const NUM_SCALES: ReadonlyMap<string, number> = new Map([['thousand', 1e3], ['million', 1e6], ['billion', 1e9], ['trillion', 1e12]])
const NUM_WORD_SRC = [...NUM_UNITS.keys(), ...NUM_TENS.keys(), 'hundred', ...NUM_SCALES.keys()]
  .sort((x, y) => y.length - x.length).join('|')
const NUM_WORDS_RE = new RegExp(
  `(?<![\\p{L}\\p{N}_-])(?:${NUM_WORD_SRC})(?:(?:[ -]| and )(?:${NUM_WORD_SRC})){0,12}(?![\\p{L}\\p{N}_])`,
  'giu',
)

export function scanNumberWords(s: string): NumberWordToken[] {
  const out: NumberWordToken[] = []
  for (const m of s.matchAll(NUM_WORDS_RE)) {
    const words = m[0].toLowerCase().split(/[ -]+/).filter(w => w !== 'and')
    let total = 0
    let cur = 0
    let weighty = false // has a tens / hundred / scale word, or a teen
    let ok = true
    for (const w of words) {
      if (NUM_UNITS.has(w)) {
        const v = NUM_UNITS.get(w)!
        if (v >= 13) weighty = true
        // "nineteen ninety-nine" / "twenty twenty" are years or lists, not
        // one cardinal — refuse rather than guess a value.
        if (v >= 10 ? cur % 100 !== 0 : (cur % 10 !== 0 || cur % 100 === 10)) ok = false
        cur += v
      } else if (NUM_TENS.has(w)) {
        weighty = true
        if (cur % 100 !== 0) ok = false
        cur += NUM_TENS.get(w)!
      } else if (w === 'hundred') {
        weighty = true
        cur = (cur === 0 ? 1 : cur) * 100
      } else if (NUM_SCALES.has(w)) {
        weighty = true
        total += (cur === 0 ? 1 : cur) * NUM_SCALES.get(w)!
        cur = 0
      } else ok = false
    }
    if (!ok || !weighty) continue
    const value = total + cur
    if (!Number.isSafeInteger(value)) continue
    out.push({ text: m[0], type: 'number', start: m.index, end: m.index + m[0].length, key: String(value), percent: false, words: true })
  }
  return out
}

const NOT_UNITS: ReadonlySet<string> = new Set(['today', 'tomorrow', 'yesterday', 'am', 'pm', 'total', 'per', 'out', 'times', 'more', 'less'])

// HARDENING(R4-5): "x4" / "X12" standing alone (not "0x4F", "x86", "x64",
// "abc4", "x4.2", "x4b") is the multiplier 4 / 12.
function multiplierAt(s: string, start: number, len: number): boolean {
  const c = s.charAt(start - 1)
  if ((c !== 'x' && c !== 'X') || isWordAt(s, start - 2) || len > 4) return false
  for (let k = start; k < start + len; k++) if (!isDigit(s, k)) return false
  const digits = s.slice(start, start + len)
  if (digits === '86' || digits === '64' || digits === '32') return false
  const e = start + len
  return !isWordAt(s, e) && !(s.charAt(e) === '.' && isDigit(s, e + 1))
}

function isDigit(s: string, i: number): boolean {
  const cc = s.charCodeAt(i)
  return cc >= 48 && cc <= 57
}

function isListMarker(s: string, start: number, end: number): boolean {
  const c = s.charAt(end)
  if (c !== '.' && c !== ')') return false
  const after = s.charAt(end + 1)
  if (after !== ' ' && after !== '\t') return false
  let j = start - 1
  while (j >= 0 && (s.charAt(j) === ' ' || s.charAt(j) === '\t') && start - j < 12) j--
  return j < 0 || s.charAt(j) === '\n'
}

function scanNumbers(s: string): RawEntity[] {
  const out: RawEntity[] = scanNumberTokens(s, false)
  if (/[a-z]{3}/i.test(s)) {
    for (const t of scanNumberWords(s)) out.push(t)
  }
  return out
}

// ────────────────────────────────────────────────────────────────────────────
// Proper nouns
// ────────────────────────────────────────────────────────────────────────────

// HARDENING(F03): honorifics that introduce a personal name in scripts with no
// capital letters. The one or two words that follow are extracted as a name.
const HONORIFICS: ReadonlySet<string> = new Set([
  'הרב', 'רבי', "ר'", 'מר', "גב'", 'גברת', 'ד"ר', "פרופ'", 'אדמו"ר', 'הרבי',
  'כ"ק', 'מרן', 'הגאון', 'רבנו', 'רבינו', 'הרה"ג', 'הרה"ק',
  'السيد', 'السيدة', 'الدكتور', 'الدكتورة', 'الشيخ', 'الأستاذ', 'الرئيس',
])

export const UNCASED_STOPWORDS: ReadonlySet<string> = new Set([
  // Hebrew
  'של', 'את', 'על', 'עם', 'אל', 'לא', 'כי', 'זה', 'זו', 'זאת', 'הוא', 'היא',
  'הם', 'הן', 'אני', 'אנחנו', 'אתה', 'אתם', 'גם', 'או', 'אבל', 'אם', 'כל',
  'כמו', 'רק', 'עוד', 'יש', 'אין', 'היה', 'היתה', 'הייתה', 'היו', 'יהיה',
  'להיות', 'מה', 'מי', 'איך', 'למה', 'כאשר', 'אשר', 'כך', 'כן', 'לפי', 'בין',
  'עד', 'אחרי', 'לפני', 'תחת', 'מאוד', 'יותר', 'פחות', 'כבר', 'אז', 'שם',
  'פה', 'כאן', 'הזה', 'הזאת', 'אלה', 'אלו', 'ידי', 'אחד', 'אחת', 'שני',
  'שתי', 'דבר', 'אמר', 'וכו', 'שלו', 'שלה', 'שלהם', 'אותו', 'אותה', 'אותם',
  // Arabic
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'التي',
  'الذي', 'أن', 'ان', 'إن', 'كان', 'كانت', 'لا', 'ما', 'لم', 'لن', 'قد', 'هو',
  'هي', 'هم', 'أو', 'او', 'ثم', 'بين', 'كل', 'بعد', 'قبل', 'عند', 'حتى',
  'إذا', 'اذا', 'لكن', 'أي', 'نحن', 'أنا', 'انا', 'أنت', 'كما',
])

// HARDENING(R3-1): closed lists of Hebrew / Arabic verbs that commonly follow
// a name after an honorific ("הרב כהן ימסור", "الشيخ أحمد قال"), plus the
// honorific suffixes written after a name (שליט"א, ז"ל). Such a word is never
// part of the name. A one-letter conjunction prefix (ו / و / ف) is seen through.
const UNCASED_VERBS: ReadonlySet<string> = new Set([
  // Hebrew: say / give / teach / write / confirm / announce / arrive / take place ...
  'אמר', 'אמרה', 'אומר', 'אומרת', 'יאמר', 'תאמר', 'מסר', 'מסרה', 'מוסר', 'מוסרת', 'ימסור', 'ימסר',
  'יימסר', 'תמסור', 'לימד', 'לימדה', 'מלמד', 'מלמדת', 'ילמד', 'ילמדו', 'תלמד', 'כתב', 'כתבה', 'כותב',
  'כותבת', 'יכתוב', 'אישר', 'אישרה', 'מאשר', 'מאשרת', 'יאשר', 'תאשר', 'הודיע', 'הודיעה', 'מודיע',
  'יודיע', 'ענה', 'ענתה', 'עונה', 'יענה', 'השיב', 'השיבה', 'ישיב', 'ביקש', 'ביקשה', 'מבקש', 'יבקש',
  'הסביר', 'הסבירה', 'מסביר', 'יסביר', 'הגיע', 'הגיעה', 'יגיע', 'תגיע', 'דיבר', 'דיברה', 'מדבר',
  'ידבר', 'ידברו', 'תדבר', 'חתם', 'חתמה', 'יחתום', 'שלח', 'שלחה', 'ישלח', 'פסק', 'פוסק', 'יפסוק',
  'קבע', 'קבעה', 'החליט', 'החליטה', 'יחליט', 'הציג', 'הציגה', 'יציג', 'השתתף', 'ישתתף', 'פתח',
  'יפתח', 'סיים', 'יסיים', 'הנחה', 'ינחה', 'נאם', 'ינאם', 'דרש', 'ידרוש', 'יתקיים', 'תתקיים',
  'התקיים', 'התקיימה', 'מתקיים', 'יחול', 'נפטר', 'נפטרה', 'נולד', 'נולדה', 'סירב', 'סירבה', 'דחה',
  'טען', 'טענה', 'הוסיף', 'הוסיפה', 'ציין', 'ציינה', 'הדגיש', 'הדגישה', 'הורה', 'הורתה', 'שאל', 'שאלה',
  // Hebrew honorific suffixes
  'שליט"א', 'שליטא', 'זצ"ל', 'זצוק"ל', 'ז"ל', 'ע"ה', 'הי"ד', 'נ"י', 'שיחי\'', 'שיחי', 'זי"ע',
  // Arabic
  'قال', 'قالت', 'يقول', 'تقول', 'سيقول', 'أكد', 'أكدت', 'يؤكد', 'أعلن', 'أعلنت', 'يعلن', 'كتب', 'كتبت',
  'يكتب', 'وافق', 'وافقت', 'يوافق', 'أشار', 'أشارت', 'أوضح', 'أوضحت', 'صرح', 'صرحت', 'تحدث', 'تحدثت',
  'يتحدث', 'سيتحدث', 'ألقى', 'ألقت', 'يلقي', 'سيلقي', 'حضر', 'حضرت', 'سيحضر', 'ذكر', 'ذكرت', 'أضاف',
  'أضافت', 'رفض', 'رفضت', 'طلب', 'طلبت', 'وقع', 'وقعت', 'قدم', 'قدمت', 'سيقدم', 'أجاب', 'أجابت',
  'سأل', 'سألت', 'أعلم', 'أبلغ', 'أبلغت', 'توفي', 'توفيت', 'ولد', 'ولدت', 'افتتح', 'سيفتتح', 'اختتم',
])

export function isUncasedNonName(w0: string): boolean {
  const w = w0.replace(/[״]/g, '"').replace(/[׳’]/g, "'")
  if (UNCASED_VERBS.has(w) || isUncasedStop(w)) return true
  const c = w.charAt(0)
  return w.length > 3 && (c === 'ו' || c === 'و' || c === 'ف') && UNCASED_VERBS.has(w.slice(1))
}

// stopword test that also sees through a one-letter Hebrew/Arabic prefix ("וגם")
export function isUncasedStop(w: string): boolean {
  if (UNCASED_STOPWORDS.has(w)) return true
  // only the conjunction / relative prefixes, so "כהן" is not read as כ + "הן"
  const c = w.charAt(0)
  return w.length > 2 && (c === 'ו' || c === 'ש' || c === 'و') && UNCASED_STOPWORDS.has(w.slice(1))
}

function isSpacedUncased(cc: number): boolean {
  // Hebrew and Arabic letters: caseless scripts that DO separate words with
  // spaces, so a word-level heuristic is meaningful.
  return (cc >= 0x05d0 && cc <= 0x05ea) || (cc >= 0x0620 && cc <= 0x064a) || (cc >= 0x0671 && cc <= 0x06d3)
}

const TITLE_BEFORE_DOT = /(?:^|[^\p{L}])(?:Dr|Mr|Mrs|Ms|Prof|St|Sr|Jr|Rev|Gen|Col|Lt|Sgt|Hon)$/u

function isSentenceStart(s: string, idx: number): boolean {
  // HARDENING(F04): besides . ! ? a sentence (or a heading / list item) also
  // starts after a newline, a colon, a bullet or an opening quote/bracket.
  let j = idx - 1
  for (let hops = 0; hops < 6; hops++) {
    while (j >= 0 && (s.charAt(j) === ' ' || s.charAt(j) === '\t')) j--
    if (j < 0) return true
    const prev = s.charAt(j)
    if (prev === '.' && TITLE_BEFORE_DOT.test(s.slice(Math.max(0, j - 5), j))) return false // "approved by Dr. Smith" — not a sentence break
    if (prev === '\n' || prev === '\r' || prev === '.' || prev === '!' || prev === '?' || prev === ':' || prev === '…') return true
    if ('"\'“‘(*_#>-–—•·['.includes(prev)) {
      j--
      continue
    }
    return false
  }
  return false
}

interface WordTok {
  text: string
  start: number
  end: number
  kind: 'cap' | 'uncased' | 'other'
  /** HARDENING(R-F04): written as a possessive (X's). */
  poss?: true
}

// HARDENING(F03/F04/F13/F16): proper-noun scan rewritten as one linear pass
// over Unicode word tokens.
//   - \p{Lu}\p{Ll} instead of [A-Z][a-z]: "José García", "Иван Петров",
//     "Łódź" are whole names now (the ASCII regex produced "Jos" / "Garc").
//   - A multi-word name at sentence start is extracted when prose follows it
//     ("John Smith approved the wire."); title-case headings are not.
//   - A single capitalised word is extracted when it occurs mid-sentence even
//     once ("approved by Henderson"), or ≥ 2 times anywhere (original rule).
//   - Sentence-initial function words are filtered (FUNCTION_WORDS).
//   - Hebrew/Arabic: honorific-introduced names and non-stopword words that
//     occur ≥ 2 times. Scripts without word spacing (CJK, Thai) are not
//     extracted; the classifier reports them as `unverifiable_script`.
function scanProperNouns(s: string, stopwords: ReadonlySet<string>, functionWords: ReadonlySet<string>): RawEntity[] {
  const out: RawEntity[] = []
  const isStop = (w: string): boolean => {
    const l = w.toLowerCase().replace(/’/g, "'")
    return stopwords.has(l) || functionWords.has(l)
  }

  // tokens: letters/marks/digits, with inner apostrophes or Hebrew gershayim
  const tokRe = /[\p{L}\p{M}\p{N}_]+(?:['’"״׳][\p{L}\p{M}\p{N}_]+)*['׳]?/gu
  const toks: WordTok[] = []
  for (const m of s.matchAll(tokRe)) {
    let text = m[0]
    const start = m.index
    // English possessive is not part of the name
    const poss = /['’]s$/.exec(text)
    if (poss) text = text.slice(0, -2)
    else if (text.endsWith("'") && !isSpacedUncased(text.charCodeAt(0))) text = text.slice(0, -1)
    if (text.includes('"') && !isSpacedUncased(text.charCodeAt(0))) text = text.slice(0, text.indexOf('"'))
    if (text === '') continue
    const cp = text.codePointAt(0)!
    const first = String.fromCodePoint(cp)
    let kind: WordTok['kind'] = 'other'
    if (isUpperU(first) && text.length <= 64 && !/[\p{N}_]/u.test(text) && hasLower(text)) kind = 'cap'
    else if (isSpacedUncased(cp) && !/[\p{N}_]/u.test(text)) kind = 'uncased'
    const tok: WordTok = { text, start, end: start + text.length, kind }
    if (poss) tok.poss = true
    toks.push(tok)
  }

  const singles = new Map<string, { hits: WordTok[]; mid: boolean }>()
  const noteSingle = (t: WordTok, mid: boolean): void => {
    if ([...t.text].length < 3 || isStop(t.text)) return
    let e = singles.get(t.text)
    if (!e) {
      e = { hits: [], mid: false }
      singles.set(t.text, e)
    }
    e.hits.push(t)
    if (mid) e.mid = true
  }

  for (let i = 0; i < toks.length; i++) {
    if (toks[i]!.kind !== 'cap') continue
    // maximal run of capitalised tokens separated by spaces/tabs or one hyphen
    let j = i
    while (j + 1 < toks.length && toks[j + 1]!.kind === 'cap' && isNameGap(s, toks[j]!.end, toks[j + 1]!.start)) j++
    let a = i
    const atStart = isSentenceStart(s, toks[i]!.start)
    if (atStart) {
      // "However Bob said" → the leading function word is not part of a name
      while (a <= j && isStop(toks[a]!.text)) a++
    }
    const count = j - a + 1
    if (count >= 2) {
      const run = toks.slice(a, j + 1)
      const allStop = run.every(t => stopwords.has(t.text.toLowerCase()))
      // At sentence start, require prose to continue after the span so that
      // title-case headings ("Task Complete.", "Next Steps:") are not names.
      // HARDENING(R-F04): a mid-sentence title-case span containing a
      // CamelCase brand word ("the GitHub Actions workflow", "a PowerShell
      // Core script") is a product name, not a person or organisation claim:
      // not extracted. (Chosen over per-word grounding, which could not
      // clear "GitHub Actions" against ".github/workflows/ci.yml".)
      // HARDENING(R3-3): ... but a span after a person cue is never dropped
      // ("approved by JoAnn Torres", "by Michael TorresGroup"), and otherwise
      // only the CamelCase token is dropped: the rest is scanned on its own.
      const product = !atStart && !personCue(s, toks, a) && run.some(t => isCamelBrand(t.text))
      const ok = !allStop && !product && (!atStart || proseFollows(s, toks[j]!.end))
      if (product) {
        let k = 0
        while (k < run.length) {
          if (isCamelBrand(run[k]!.text)) {
            k++
            continue
          }
          let e = k
          while (e + 1 < run.length && !isCamelBrand(run[e + 1]!.text)) e++
          if (e > k) {
            const start = run[k]!.start
            const end = run[e]!.end
            out.push({ text: s.slice(start, end), type: 'proper_noun', start, end })
          } else noteSingle(run[k]!, singleCue(s, toks, a + k))
          k = e + 1
        }
      } else if (ok) {
        const start = toks[a]!.start
        const end = toks[j]!.end
        // `initial`: the first word may be an ordinary sentence opener
        // ("Yesterday Alice called") — the classifier also tries the span
        // without it before declaring the name unfound.
        out.push({ text: s.slice(start, end), type: 'proper_noun', start, end, initial: atStart && a === i })
      } else if (!allStop) {
        for (const t of run) noteSingle(t, false)
      }
    } else if (count === 1) {
      // HARDENING(R-F04): one capitalised word seen once counts as a name only
      // after a person cue ("approved by Henderson", "with Patel", "Dr. Chen")
      // or as a possessive ("Henderson's"). "In Python", "the Docker build",
      // "in Excel", "use PowerShell" are not names. Repeats (>= 2) still are.
      noteSingle(toks[a]!, toks[a]!.poss === true || personCue(s, toks, a) || singleCue(s, toks, a, atStart))
    }
    i = j
  }
  for (const [text, e] of singles) {
    if (!e.mid && e.hits.length < 2) continue
    for (const h of e.hits) out.push({ text, type: 'proper_noun', start: h.start, end: h.end })
  }

  // Caseless, space-delimited scripts (Hebrew, Arabic).
  const seen = new Map<string, WordTok[]>()
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!
    if (t.kind !== 'uncased') continue
    if (HONORIFICS.has(t.text.replace(/[״]/g, '"').replace(/[׳’]/g, "'"))) {
      let j = i
      while (j + 1 < toks.length && j - i < 2 && toks[j + 1]!.kind === 'uncased' &&
        isNameGap(s, toks[j]!.end, toks[j + 1]!.start) && !isUncasedNonName(toks[j + 1]!.text)) j++
      // HARDENING(R3-1): round 2 cut "הרב משה לוי ימסור" to the first word
      // whenever the pair neither recurred nor ended the clause, and grounded
      // the bare first name ("משה") against "הרב משה כהן": a wrong surname
      // passed. The second word is now dropped only when it is on a closed
      // verb list ("הרב כהן יתקיים", "الشيخ أحمد قال"). A one-word name is
      // marked `nameEnd`: the context name must end there too.
      if (j > i) {
        const start = toks[i + 1]!.start
        const end = toks[j]!.end
        const e: RawEntity = { text: s.slice(start, end), type: 'proper_noun', start, end }
        if (j === i + 1) e.nameEnd = true
        out.push(e)
        i = j
        continue
      }
    }
    // HARDENING(R3-1): a closed-list verb repeated twice is not a name either
    if ([...t.text].length < 3 || isUncasedNonName(t.text) || HONORIFICS.has(t.text)) continue
    const list = seen.get(t.text) ?? []
    list.push(t)
    seen.set(t.text, list)
  }
  for (const [text, hits] of seen) {
    if (hits.length < 2) continue
    for (const h of hits) out.push({ text, type: 'proper_noun', start: h.start, end: h.end })
  }
  return out
}

// HARDENING(R-F04): words that introduce a person.
const PERSON_CUES: ReadonlySet<string> = new Set(['by', 'with', 'from', 'to', 'per', 'cc'])
const HONORIFIC_BEFORE = /(?:^|[^\p{L}])(?:Dr|Mr|Mrs|Ms|Prof|Mx|Rabbi|Rav|Rebbetzin|Sir|Dame)\.?[ \t]{1,3}$/u

function personCue(s: string, toks: WordTok[], a: number): boolean {
  const t = toks[a]!
  if (HONORIFIC_BEFORE.test(s.slice(Math.max(0, t.start - 14), t.start))) return true
  if (a === 0) return false
  const prev = toks[a - 1]!
  if (!/^[ \t]{1,3}$/.test(s.slice(prev.end, t.start))) return false
  return PERSON_CUES.has(prev.text.toLowerCase())
}

// HARDENING(R3-2): further cues for a single capitalised word mentioned once
// ("The refund is fine, Henderson said.", "Signed, Henderson", "| Henderson |
// $50 |", "Approver: Henderson", "and Henderson approved it"):
//   - a trailing claim verb, mid-sentence only (a sentence-initial "Refund
//     approved." is a status line, not a name);
//   - a sign-off ("Signed," "Regards," "Best," "Thanks," at line start, or a
//     dash "—" / "-- " at line start or after a sentence end);
//   - alone in a Markdown table cell (header rows excluded);
//   - alone after a label colon at the end of a line.
// "In Python", "the Docker build", "in Excel", "use PowerShell" match none.
const TRAILING_CUES: ReadonlySet<string> = new Set([
  'said', 'says', 'approved', 'signed', 'confirmed', 'wrote', 'replied', 'agreed',
  'authorised', 'authorized', 'rejected', 'denied',
])
const SIGNOFF_RE = /^(?:signed|regards|best|best regards|kind regards|warm regards|thanks|thank you|many thanks|cheers|sincerely|yours sincerely|yours truly|respectfully)$/i

function singleCue(s: string, toks: WordTok[], a: number, atStart = false): boolean {
  const t = toks[a]!
  const next = toks[a + 1]
  if (!atStart && next !== undefined && /^[ \t]{1,3}$/.test(s.slice(t.end, next.start)) &&
    TRAILING_CUES.has(next.text.toLowerCase())) return true
  return signoffBefore(s, t.start) || tableCell(s, t.start, t.end) || labelLine(s, t.start, t.end)
}

function lineStart(s: string, i: number): number {
  let k = i
  while (k > 0 && i - k < SPAN && s.charAt(k - 1) !== '\n') k--
  return k
}

function signoffBefore(s: string, start: number): boolean {
  let j = start - 1
  while (j >= 0 && start - j < 8 && (s.charAt(j) === ' ' || s.charAt(j) === '\t')) j--
  if (j < 0) return false
  const c = s.charAt(j)
  if (c === '\u{2014}' || c === '\u{2013}' || (c === '-' && s.charAt(j - 1) === '-')) {
    let k = c === '-' ? j - 2 : j - 1
    while (k >= 0 && j - k < 8 && (s.charAt(k) === ' ' || s.charAt(k) === '\t')) k--
    return k < 0 || '\n.!?'.includes(s.charAt(k))
  }
  if (c === '\n') { // the name on the line after the sign-off
    j--
    if (s.charAt(j) === '\r') j--
    while (j >= 0 && (s.charAt(j) === ' ' || s.charAt(j) === '\t')) j--
  }
  if (s.charAt(j) !== ',') return false
  const ls = lineStart(s, j)
  return SIGNOFF_RE.test(s.slice(ls, j).trim())
}

function tableCell(s: string, start: number, end: number): boolean {
  let a = start - 1
  while (a >= 0 && (s.charAt(a) === ' ' || s.charAt(a) === '\t')) a--
  let b = end
  while (b < s.length && (s.charAt(b) === ' ' || s.charAt(b) === '\t')) b++
  if (s.charAt(a) !== '|' || s.charAt(b) !== '|') return false
  // header row: the next line is the |---| separator
  let nl = b
  while (nl < s.length && nl - b < SPAN && s.charAt(nl) !== '\n') nl++
  if (s.charAt(nl) !== '\n') return true
  nl++
  return !/^[ \t]*\|?[ \t]*:?-{3,}/.test(s.slice(nl, nl + 12))
}

function labelLine(s: string, start: number, end: number): boolean {
  let a = start - 1
  while (a >= 0 && start - a < 8 && (s.charAt(a) === ' ' || s.charAt(a) === '\t')) a--
  if (s.charAt(a) !== ':' || a === 0 || s.charAt(a - 1) === ':') return false
  let b = end
  if (s.charAt(b) === '.') b++
  while (b < s.length && (s.charAt(b) === ' ' || s.charAt(b) === '\t' || s.charAt(b) === '\r')) b++
  return b >= s.length || s.charAt(b) === '\n'
}

// "GitHub", "PowerShell", "JavaScript" (but not "McDonald", "MacArthur", "DeVito")
function isCamelBrand(w: string): boolean {
  if (!/^\p{Lu}\p{Ll}+\p{Lu}/u.test(w)) return false
  return !/^(?:Mc|Mac|De|Di|Da|Du|La|Le|Van|Von|Fitz)\p{Lu}/u.test(w)
}

function hasLower(text: string): boolean {
  for (const ch of text) {
    if (isLowerU(ch)) return true
  }
  return false
}

function isNameGap(s: string, from: number, to: number): boolean {
  if (to - from === 1) return s.charAt(from) === ' ' || s.charAt(from) === '\t' || s.charAt(from) === '-'
  if (to - from > 4 || to <= from) return false
  for (let k = from; k < to; k++) {
    const c = s.charAt(k)
    if (c !== ' ' && c !== '\t') return false
  }
  return true
}

function proseFollows(s: string, end: number): boolean {
  let k = end
  if (s.charAt(k) === "'" || s.charAt(k) === '’') return true // possessive: "John Smith's wire"
  while (k < s.length && k - end < 4 && (s.charAt(k) === ' ' || s.charAt(k) === '\t')) k++
  if (k === end || k >= s.length) return false
  const cp = s.codePointAt(k)!
  const ch = String.fromCodePoint(cp)
  return isLowerU(ch) || (cp >= 48 && cp <= 57)
}

// ────────────────────────────────────────────────────────────────────────────
// Overlap resolution + date/number tiebreaker
// ────────────────────────────────────────────────────────────────────────────

function applyDateNumberTiebreaker(candidates: PriorityCandidate[], output: string): void {
  const relUnit = /\d+\s+(?:days?|weeks?|months?|years?|hours?|minutes?|seconds?)$/i
  const sentences = splitSentencesOriginal(output)
  const toDrop = new Set<number>()

  // HARDENING(F26): the twin lookup and the nearby-date scan were both
  // O(candidates²) (9–11 s on 200 KB of "3 days "). Twins are now found through
  // a span-keyed map and nearby dates through a start-sorted list.
  const numberAt = new Map<string, number>()
  const dates: number[] = []
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!
    if (c.type === 'number') {
      const k = `${c.start}:${c.end}`
      if (!numberAt.has(k)) numberAt.set(k, i)
    } else if (c.type === 'date') dates.push(i)
  }
  dates.sort((x, y) => candidates[x]!.start - candidates[y]!.start)
  const datePos = new Map<number, number>()
  dates.forEach((ci, k) => datePos.set(ci, k))

  let sIdx = 0
  for (const i of dates) {
    const a = candidates[i]!
    if (!relUnit.test(a.text)) continue
    const twinNumberIdx = numberAt.get(`${a.start}:${a.end}`)
    if (twinNumberIdx === undefined) continue

    while (sIdx < sentences.length && sentences[sIdx]![1] < a.end) sIdx++
    const sentence = sIdx < sentences.length && sentences[sIdx]![0] <= a.start ? sentences[sIdx] : undefined
    if (!sentence) {
      // Default to number, drop the date candidate.
      toDrop.add(i)
      continue
    }

    let hasNearbyDate = false
    const k0 = datePos.get(i)!
    for (const dir of [-1, 1]) {
      for (let k = k0 + dir, steps = 0; k >= 0 && k < dates.length && steps < 24; k += dir, steps++) {
        const other = candidates[dates[k]!]!
        if (other.start < sentence[0] || other.end > sentence[1]) continue
        const dist = Math.min(Math.abs(other.start - a.end), Math.abs(other.end - a.start))
        if (dist <= 30) {
          hasNearbyDate = true
          break
        }
      }
      if (hasNearbyDate) break
    }

    if (hasNearbyDate) {
      toDrop.add(twinNumberIdx)
    } else {
      toDrop.add(i)
    }
  }

  if (toDrop.size === 0) return
  let w = 0
  for (let r = 0; r < candidates.length; r++) {
    if (!toDrop.has(r)) candidates[w++] = candidates[r]!
  }
  candidates.length = w
}

export function splitSentencesOriginal(s: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let start = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i)
    if (c !== '.' && c !== '!' && c !== '?') continue
    const prev = i > 0 ? s.charAt(i - 1) : ''
    const next = i + 1 < s.length ? s.charAt(i + 1) : ''
    const isDecimal =
      c === '.' &&
      prev !== '' && prev >= '0' && prev <= '9' &&
      next !== '' && next >= '0' && next <= '9'
    if (isDecimal) continue
    if (next === '' || /\s/.test(next)) {
      out.push([start, i + 1])
      let j = i + 1
      while (j < s.length && /\s/.test(s.charAt(j))) j++
      start = j
      i = j - 1
    }
  }
  if (start < s.length) out.push([start, s.length])
  return out
}

function resolveOverlaps(candidates: PriorityCandidate[]): RawEntity[] {
  // Sort by (start asc, length desc, priority desc) — longer/higher-priority
  // candidates are accepted first; shorter overlapping candidates are dropped.
  const sorted = candidates.slice().sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start
    const lenA = a.end - a.start
    const lenB = b.end - b.start
    if (lenA !== lenB) return lenB - lenA
    return b.priority - a.priority
  })

  const accepted: PriorityCandidate[] = []
  // HARDENING(F26): `accepted.find(...)` inside this loop was O(n²) (33k number
  // entities → 1.8 s; 50k quotes → 3.7 s). Accepted spans are disjoint and in
  // start order, so the only span a new candidate can overlap is the last one.
  let lastEnd = -1
  for (const cand of sorted) {
    if (cand.start >= lastEnd) {
      accepted.push(cand)
      lastEnd = cand.end
    } else if (cand.end > lastEnd && cand.priority > PRIORITY.proper_noun &&
      accepted[accepted.length - 1]!.type === 'proper_noun') {
      // HARDENING(F04): a heuristic proper-noun span ("Due March") must not
      // swallow the start of a precise entity ("March 4, 2026") it merely
      // overlaps; the precise one replaces it.
      accepted[accepted.length - 1] = cand
      lastEnd = cand.end
    }
    // Contained or partially overlapping candidates are dropped (greedy keeps
    // the existing, at-least-as-long / at-least-as-high-priority span).
  }

  // Dedupe and sort by start.
  const seen = new Set<string>()
  const uniq: RawEntity[] = []
  for (const e of accepted) {
    const key = `${e.start}:${e.end}:${e.type}`
    if (seen.has(key)) continue
    seen.add(key)
    const { priority: _p, ...rest } = e
    void _p
    uniq.push(rest)
  }
  uniq.sort((a, b) => a.start - b.start)
  return uniq
}

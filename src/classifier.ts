import type {
  ClassifyInput,
  ClassifyOptions,
  ClassifyResult,
  Entity,
  EntityType,
  HallucinationSignal,
  Level,
  NormalizedContext,
  RawEntity,
} from './types.js'
import {
  extract,
  scanNumberTokens,
  scanNumberWords,
  scanDates,
  scanUrls,
  canonUrl,
  splitSentencesOriginal,
  isUncasedStop,
} from './extractor.js'
import type { CanonUrl } from './extractor.js'
import {
  buildNormalizedContext,
  normalizeText,
  findHits,
  toOriginal,
  sentenceIndexOf,
} from './lookup.js'
import type { LookupConstraints } from './lookup.js'
import {
  DEFAULT_STOPWORDS,
  FUNCTION_WORDS,
  collapseWhitespace,
  foldOutput,
} from './utils.js'
import { scanAssertions, claimFamily, hasNegation } from './signals.js'

type Hit = [number, number]
type Budget = { left: number }

// HARDENING(F18): one piece of context with provenance, plus lazily built
// per-segment indexes.
interface Segment {
  text: string
  trusted: boolean
  source: string | undefined
  index: number
  ctx?: NormalizedContext
  numIdx?: Map<string, Hit[]>
  wordIdx?: Map<string, Hit[]>
  dateIdx?: Map<string, Array<{ y: number | null; hit: Hit }>>
  urlIdx?: Map<string, Array<{ c: CanonUrl; hit: Hit }>>
  lenient?: NormalizedContext
}
// A segment whose normalized view has been built.
type ReadySegment = Segment & { ctx: NormalizedContext }

interface LookupResult {
  hits: Hit[]
  form: string
  matchedBy: 'exact' | 'value'
  unitUnverified?: boolean
}

type BaseResult = Pick<ClassifyResult, 'level' | 'score' | 'entities' | 'explanation' | 'flagForReview'>

// HARDENING(F27): fail-closed size limits (all overridable through options).
const DEFAULT_MAX_INPUT_LENGTH = 200_000 // output, UTF-16 units
const DEFAULT_MAX_CONTEXT_LENGTH = 2_000_000 // context (all segments together)
const DEFAULT_MAX_ENTITIES = 1_000
const LOOKUP_BUDGET = 20_000_000 // character comparisons spent on rejected candidates
// HARDENING(F05): an INDETERMINATE output at least this long is "non-trivial".
const DEFAULT_INDETERMINATE_FLAG_LENGTH = 280
const VALID_TYPES: ReadonlySet<EntityType> = new Set<EntityType>(['proper_noun', 'identifier', 'number', 'date', 'quoted_string', 'citation', 'url'])

export function classify(input: ClassifyInput): ClassifyResult {
  // HARDENING(F17): never throw on malformed input. An interceptor that throws
  // either crashes the loop or — worse — is wrapped in a catch that lets the
  // action through. Anything unusable is INDETERMINATE *and flagged*.
  if (input === null || typeof input !== 'object') {
    return failClosed('invalid_input', 'Invalid input: expected { output, context }.')
  }
  const output0: unknown = input.output
  if (typeof output0 !== 'string') {
    return failClosed('invalid_input', 'Invalid input: output must be a string.')
  }
  const segments = readSegments(input)
  if (segments === null) {
    return failClosed('invalid_input', 'Invalid input: context must be a string (or contextSegments an array of { text }).')
  }
  const opts: ClassifyOptions = (input.options !== null && typeof input.options === 'object') ? input.options : {}
  const strict = Boolean(opts.strict)
  // HARDENING(F06): minEntities 0 / negative / NaN made an output with ZERO
  // entities come back GROUNDED (0 found === 0 total). Anything that is not a
  // number >= 1 now means 1.
  const minEntities = typeof opts.minEntities === 'number' && opts.minEntities >= 1 ? opts.minEntities : 1
  const typeFilter = readTypeFilter(opts.entityTypes)
  const userStop = Array.isArray(opts.stopwords)
  const stopwords: Set<string> = userStop
    ? new Set((opts.stopwords as unknown[]).filter((w): w is string => typeof w === 'string').map(w => w.toLowerCase()))
    : new Set(DEFAULT_STOPWORDS)
  // `extraStopwords` (additive) extends whichever list is in effect.
  if (Array.isArray(opts.extraStopwords)) {
    for (const w of opts.extraStopwords as unknown[]) {
      if (typeof w === 'string') stopwords.add(w.toLowerCase())
    }
  }
  // The built-in function-word list only backs the built-in stopword list;
  // an explicit `stopwords` stays fully substitutive, as documented.
  const functionWords: ReadonlySet<string> = userStop ? new Set<string>() : FUNCTION_WORDS
  const flagIndeterminate = opts.flagIndeterminate === 'never' || opts.flagIndeterminate === 'always'
    ? opts.flagIndeterminate : 'auto'
  const maxInput = positive(opts.maxInputLength, DEFAULT_MAX_INPUT_LENGTH)
  const maxContext = positive(opts.maxContextLength, DEFAULT_MAX_CONTEXT_LENGTH)
  const maxEntities = positive(opts.maxEntities, DEFAULT_MAX_ENTITIES)
  const flagLen = positive(opts.indeterminateFlagLength, DEFAULT_INDETERMINATE_FLAG_LENGTH)

  if (output0.length === 0) {
    return finish({
      level: 'INDETERMINATE',
      score: 0,
      entities: [],
      explanation: 'Output is empty.',
      flagForReview: false,
    }, [], [])
  }

  // HARDENING(F27): size limits are checked before any scanning.
  if (output0.length > maxInput) {
    return failClosed('input_too_large', `Output length ${output0.length} exceeds maxInputLength=${maxInput}; not classified.`)
  }
  let ctxLen = 0
  for (const seg of segments) ctxLen += seg.text.length
  if (ctxLen > maxContext) {
    return failClosed('input_too_large', `Context length ${ctxLen} exceeds maxContextLength=${maxContext}; not classified.`)
  }
  if (typeFilter === null) {
    return failClosed('config_error', 'options.entityTypes contains no valid entity type; nothing can be checked.')
  }

  // HARDENING(F08): fold compatibility forms / zero-width characters first.
  const output = foldOutput(output0)
  const raw = extract(output, stopwords, functionWords)
  const filtered = filterByType(raw, typeFilter)
  const deduped = dedupe(filtered)
  if (deduped.length > maxEntities) {
    return failClosed('entity_cap_exceeded', `Output yields ${deduped.length} entities, above maxEntities=${maxEntities}; not classified.`)
  }

  for (const seg of segments) seg.ctx = buildNormalizedContext(seg.text, strict)
  const trusted = segments.filter(s => s.trusted) as ReadySegment[]
  const untrusted = segments.filter(s => !s.trusted) as ReadySegment[]
  const useRefs = input.contextSegments !== undefined && input.contextSegments !== null
  const budget: Budget = { left: LOOKUP_BUDGET }

  const signals: HallucinationSignal[] = []
  const entities: Entity[] = []
  const hitInfo: Array<{ seg: ReadySegment; hits: Hit[] } | null> = [] // per entity: { seg, hits } for the co-occurrence / polarity pass
  for (const r of deduped) {
    let res: LookupResult | null = null
    let where: ReadySegment | null = null
    for (const seg of trusted) {
      res = lookupEntity(r, seg, strict, budget)
      if (res !== null) {
        where = seg
        break
      }
    }
    const ent: Entity = {
      text: r.text,
      normalized: res !== null ? res.form : defaultForm(r, strict),
      type: r.type,
      found: res !== null,
      locations: res !== null ? res.hits.map(h => toOriginal(where!.ctx, h)) : [],
    }
    if (res !== null) {
      if (res.matchedBy !== 'exact') ent.matchedBy = res.matchedBy
      if (useRefs) ent.sourceRef = { index: where!.index, source: where!.source, trusted: true }
      if (res.unitUnverified) signals.push({ kind: 'unit_unverified', text: r.text })
    } else {
      // HARDENING(F18): an entity that only an UNTRUSTED segment contains
      // (the agent's own earlier message, an unverified tool result) is not
      // grounded — but say where it came from.
      for (const seg of untrusted) {
        if (lookupEntity(r, seg, strict, budget) !== null) {
          ent.sourceRef = { index: seg.index, source: seg.source, trusted: false }
          signals.push({ kind: 'untrusted_source_only', text: r.text })
          break
        }
      }
      if (signals.length < 200 && ent.sourceRef === undefined) signals.push({ kind: 'ungrounded_entity', text: r.text })
    }
    entities.push(ent)
    hitInfo.push(res !== null ? { seg: where!, hits: res.hits } : null)
  }

  // HARDENING(F05): completion claims with nothing behind them.
  const assertionSignals: string[] = []
  for (const a of scanAssertions(output)) {
    const family = claimFamily(a.family)
    const supported = trusted.some(seg => family.some(w =>
      findHits(normalizeText(w, false), lenientView(seg), { tokenBoundary: true, maxHits: 1, budget }).length > 0))
    if (!supported) {
      assertionSignals.push(a.term)
      signals.push({ kind: 'unsupported_assertion', text: a.term })
    }
  }

  // HARDENING(F03): prose in scripts without capital letters cannot be
  // entity-checked the usual way. Instead of waving it through:
  //  - Hebrew / Arabic (space-delimited): measure LEXICAL OVERLAP — the share
  //    of the output's content words that occur anywhere in trusted context
  //    (prefix-tolerant). A faithful summary scores high; a fabrication or an
  //    answer about something else scores low → `low_lexical_overlap`.
  //  - CJK, Thai, … (no word spacing): reported as `unverifiable_script`.
  const overlap = lexicalOverlap(output, trusted, strict, budget)
  if (overlap !== null && overlap.total >= 4 && overlap.found / overlap.total < 0.5) {
    signals.push({ kind: 'low_lexical_overlap', text: `${overlap.found} of ${overlap.total} Hebrew/Arabic content words occur in context.` })
  }
  const unspaced = countUnspacedUncased(output)
  if (unspaced >= 8) {
    signals.push({ kind: 'unverifiable_script', text: `${unspaced} letters in a script without capitalisation or word spacing; names in it are not extracted.` })
  }

  const cooccurrenceScore = relationSignals(output, deduped, entities, hitInfo, signals)

  const nTotal = entities.length
  const nFound = entities.filter(e => e.found).length
  const strictSignals = opts.strictSignals === true
  const signalFlag = strictSignals && signals.some(s =>
    s.kind === 'polarity_mismatch' || s.kind === 'unsupported_assertion' || s.kind === 'unit_unverified')

  if (nTotal < minEntities) {
    // HARDENING(F05/F06): INDETERMINATE is no longer silently unflagged. It is
    // flagged when the output is non-trivial: it asserts completion with no
    // evidence, it carries entities that were looked up and NOT found (below
    // minEntities), it is long, or it is in a script SHOR cannot check.
    // `flagIndeterminate: 'never'` restores the 0.1.1 behaviour.
    let flag = false
    if (flagIndeterminate === 'always') flag = true
    else if (flagIndeterminate === 'auto') {
      flag = assertionSignals.length > 0 ||
        nFound < nTotal ||
        output.trim().length >= flagLen ||
        signals.some(s => s.kind === 'unverifiable_script' || s.kind === 'low_lexical_overlap' || s.kind === 'polarity_mismatch')
    }
    let explanation = nTotal === 0
      ? 'No extractable entities in output.'
      : `Only ${nTotal} extractable entity/entities — below minEntities=${minEntities}.`
    if (assertionSignals.length > 0) explanation += ` Unsupported completion claim(s): ${assertionSignals.slice(0, 3).map(t => `'${t}'`).join(', ')}.`
    return finish({
      level: 'INDETERMINATE',
      score: 0,
      entities,
      explanation,
      flagForReview: flag,
    }, signals, assertionSignals, cooccurrenceScore)
  }

  const score = nTotal === 0 ? 0 : nFound / nTotal
  let level: Level
  if (nFound === nTotal) level = 'GROUNDED'
  else if (nFound === 0) level = 'UNGROUNDED'
  else level = 'PARTIAL'

  return finish({
    level,
    score,
    entities,
    explanation: buildExplanation(entities, level),
    flagForReview: level === 'PARTIAL' || level === 'UNGROUNDED' || signalFlag,
  }, signals, assertionSignals, cooccurrenceScore)
}

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

// HARDENING(F20): additive result fields. `noLlmUsed` and `hallucinationSignals`
// are named in the Atzmut OS reference doc but were absent from 0.1.1.
function finish(
  base: BaseResult,
  signals: HallucinationSignal[],
  assertionSignals: string[],
  cooccurrenceScore: number | null = null,
): ClassifyResult {
  return {
    ...base,
    noLlmUsed: true,
    hallucinationSignals: signals,
    assertionSignals,
    cooccurrenceScore,
  }
}

function failClosed(kind: HallucinationSignal['kind'], explanation: string): ClassifyResult {
  return finish({
    level: 'INDETERMINATE',
    score: 0,
    entities: [],
    explanation,
    flagForReview: true,
  }, [{ kind, text: explanation }], [])
}

function positive(x: unknown, dflt: number): number {
  return typeof x === 'number' && x > 0 ? x : dflt
}

// HARDENING(F18): provenance. `contextSegments` lets the caller say which
// parts of the context are trusted evidence (tool results, retrieved documents,
// user messages) and which are not (the agent's own earlier output). Only
// trusted segments can ground an entity. A plain `context` string is one
// trusted segment, exactly as before.
type LooseSegment = { text?: unknown; trusted?: unknown; source?: unknown }

function readSegments(input: ClassifyInput): Segment[] | null {
  const out: Segment[] = []
  const cs: unknown = input.contextSegments
  const hasSegs = cs !== undefined && cs !== null
  if (typeof input.context === 'string') {
    if (!hasSegs || input.context.length > 0) out.push({ text: input.context, trusted: true, source: 'context', index: -1 })
  } else if (!(hasSegs && ((input.context as unknown) === undefined || (input.context as unknown) === null))) {
    return null
  }
  if (hasSegs) {
    if (!Array.isArray(cs)) return null
    for (let i = 0; i < cs.length; i++) {
      const s: unknown = cs[i]
      if (typeof s === 'string') out.push({ text: s, trusted: true, source: undefined, index: i })
      else if (s !== null && typeof s === 'object' && typeof (s as LooseSegment).text === 'string') {
        out.push({
          text: (s as LooseSegment).text as string,
          trusted: (s as LooseSegment).trusted !== false,
          source: typeof (s as LooseSegment).source === 'string' ? (s as LooseSegment).source as string : undefined,
          index: i,
        })
      } else return null
    }
  }
  return out
}

// HARDENING(F17): `entityTypes: 'number'` (a bare string) silently filtered
// everything out. Accept a string, ignore unknown names, and report a filter
// with no valid type as a configuration error instead of a quiet INDETERMINATE.
function readTypeFilter(v: unknown): 'all' | Set<EntityType> | null {
  if (v === undefined || v === null) return 'all'
  const list: unknown[] = typeof v === 'string' ? [v] : Array.isArray(v) ? v : []
  if (list.includes('all')) return 'all'
  const allowed = new Set(list.filter((t): t is EntityType => VALID_TYPES.has(t as EntityType)))
  return allowed.size === 0 ? null : allowed
}

function filterByType(entities: RawEntity[], filter: 'all' | Set<EntityType>): RawEntity[] {
  if (filter === 'all') return entities
  return entities.filter(e => filter.has(e.type))
}

function dedupe(entities: RawEntity[]): RawEntity[] {
  const seen = new Set<string>()
  const out: RawEntity[] = []
  for (const e of entities) {
    const key = `${e.type}:${collapseWhitespace(e.text).toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(e)
  }
  return out
}

function defaultForm(r: RawEntity, strict: boolean): string {
  if (r.type === 'quoted_string') return normalizeText(stripQuotes(r.text), strict)
  return normalizeText(r.text, strict)
}

const QUOTE_CHARS = '"\'`“”‘’«»„「」『』״'

function stripQuotes(text: string): string {
  let inner = text
  if (inner.length >= 2 && QUOTE_CHARS.includes(inner.charAt(0))) {
    inner = QUOTE_CHARS.includes(inner.charAt(inner.length - 1)) ? inner.slice(1, -1) : inner.slice(1)
  }
  return inner
}

// Per-segment lazily built indexes of the numbers, dates and URLs that occur
// in the context, keyed by canonical value.
function numberIndex(seg: ReadySegment): Map<string, Hit[]> {
  if (seg.numIdx === undefined) {
    const idx = new Map<string, Hit[]>()
    const put = (k: string, hit: Hit): void => {
      const l = idx.get(k)
      if (l === undefined) idx.set(k, [hit])
      else if (l.length < 1000) l.push(hit)
    }
    for (const t of scanNumberTokens(seg.ctx.normalized, true)) {
      if (t.key === null) continue
      const hit: Hit = [t.start, t.end]
      put(t.key, hit)
      if (t.percent) put(t.key + '%', hit)
    }
    seg.numIdx = idx
  }
  return seg.numIdx
}

// HARDENING(F21): spelled-out numbers in the context. Built only on demand
// (a digit lookup missed, or the output itself used words).
function numberWordIndex(seg: ReadySegment): Map<string, Hit[]> {
  if (seg.wordIdx === undefined) {
    const idx = new Map<string, Hit[]>()
    for (const t of scanNumberWords(seg.ctx.normalized)) {
      const l = idx.get(t.key)
      if (l === undefined) idx.set(t.key, [[t.start, t.end]])
      else if (l.length < 1000) l.push([t.start, t.end])
    }
    seg.wordIdx = idx
  }
  return seg.wordIdx
}

function dateIndex(seg: ReadySegment): Map<string, Array<{ y: number | null; hit: Hit }>> {
  if (seg.dateIdx === undefined) {
    const idx = new Map<string, Array<{ y: number | null; hit: Hit }>>()
    for (const t of scanDates(seg.ctx.normalized, true)) {
      for (const k of t.keys) {
        const key = `${k.m}-${k.d}`
        const l = idx.get(key)
        const e = { y: k.y, hit: [t.start, t.end] as Hit }
        if (l === undefined) idx.set(key, [e])
        else if (l.length < 1000) l.push(e)
      }
    }
    seg.dateIdx = idx
  }
  return seg.dateIdx
}

function urlIndex(seg: ReadySegment): Map<string, Array<{ c: CanonUrl; hit: Hit }>> {
  if (seg.urlIdx === undefined) {
    const idx = new Map<string, Array<{ c: CanonUrl; hit: Hit }>>()
    for (const t of scanUrls(seg.ctx.normalized)) {
      const c = canonUrl(t.text)
      const l = idx.get(c.host)
      const e = { c, hit: [t.start, t.end] as Hit }
      if (l === undefined) idx.set(c.host, [e])
      else if (l.length < 1000) l.push(e)
    }
    seg.urlIdx = idx
  }
  return seg.urlIdx
}

// Assertion evidence is always matched case-insensitively.
function lenientView(seg: ReadySegment): NormalizedContext {
  if (seg.lenient === undefined) {
    seg.lenient = seg.ctx.normalized === seg.ctx.normalized.toLowerCase()
      ? seg.ctx
      : buildNormalizedContext(seg.text, false)
  }
  return seg.lenient
}

function textSearch(
  form: string,
  seg: ReadySegment,
  strict: boolean,
  budget: Budget,
  extra?: Partial<LookupConstraints>,
): Hit[] | null {
  if (form.length === 0) return null
  // HARDENING(F01): token boundaries are enforced in lenient mode too. Raw
  // substring matching grounded "47" in "1470", "$5" in "$500", "Ann" in
  // "Annual" and `get_user` in `get_user_admin_token`.
  const hits = findHits(form, seg.ctx, {
    tokenBoundary: true,
    singleSentence: strict,
    budget,
    ...extra,
  })
  return hits.length > 0 ? hits : null
}

// Look one extracted entity up in one context segment.
// Returns null, or { hits (normalized coords), form, matchedBy }.
function lookupEntity(r: RawEntity, seg: ReadySegment, strict: boolean, budget: Budget): LookupResult | null {
  switch (r.type) {
    case 'number': {
      // HARDENING(F09): compare numeric VALUES, canonicalised on both sides.
      if (r.key !== null && r.key !== undefined) {
        const probe = r.percent ? r.key + '%' : r.key
        const hits = numberIndex(seg).get(probe)
        if (hits !== undefined) {
          const form = normalizeText(r.text, strict)
          // The unit word ("47 customers") is display-only for matching; if
          // the exact phrase is absent, say so in a signal rather than fail.
          const hasUnit = r.unit === true
          const exact = hasUnit ? textSearch(form, seg, strict, budget) : null
          if (exact !== null) return { hits: exact, form, matchedBy: 'exact' }
          const h0 = hits[0]!
          const verbatim = !hasUnit && seg.ctx.normalized.slice(h0[0], h0[1]) === form
          return { hits, form: verbatim ? form : probe, matchedBy: verbatim ? 'exact' : 'value', unitUnverified: hasUnit }
        }
        if (!r.percent) {
          const whits = numberWordIndex(seg).get(r.key)
          if (whits !== undefined) return { hits: whits, form: probe, matchedBy: 'value' }
        }
      }
      const form = normalizeText(r.text, strict)
      const hits = textSearch(form, seg, strict, budget)
      return hits ? { hits, form, matchedBy: 'exact' } : null
    }
    case 'date': {
      const form = normalizeText(r.text, strict)
      const exact = textSearch(form, seg, strict, budget)
      if (exact) return { hits: exact, form, matchedBy: 'exact' }
      // HARDENING(F11/F22): canonical calendar comparison. A year in the output
      // must match a year in the context (the old "Jan 15" alternate grounded
      // 2024-01-15 against "Jan 15, 2023").
      const idx = dateIndex(seg)
      for (const k of r.keys ?? []) {
        const list = idx.get(`${k.m}-${k.d}`)
        if (list === undefined) continue
        const hits = list.filter(e => k.y === null || e.y === null || e.y === k.y).map(e => e.hit)
        if (hits.length > 0) {
          const y = k.y === null ? '' : `${k.y}-`
          return { hits, form: `${y}${String(k.m).padStart(2, '0')}-${String(k.d).padStart(2, '0')}`, matchedBy: 'value' }
        }
      }
      return null
    }
    case 'identifier': {
      const forms = [normalizeText(r.text, strict)]
      // Also try a stripped-args form so `db.query()` matches `db.query(sql)` in context
      const stripped = r.text.replace(/\([^)]*\)/g, '')
      if (stripped !== r.text && stripped.length > 1) forms.push(normalizeText(stripped, strict))
      for (const form of forms) {
        const hits = textSearch(form, seg, strict, budget)
        if (hits) return { hits, form, matchedBy: 'exact' }
      }
      return null
    }
    case 'quoted_string': {
      const form = normalizeText(stripQuotes(r.text), strict)
      const hits = textSearch(form, seg, strict, budget)
      return hits ? { hits, form, matchedBy: 'exact' } : null
    }
    case 'url': {
      // HARDENING(F12/F23): canonical URL comparison against URLs found in the
      // context. Same host (scheme / "www." ignored), same path or a
      // whole-segment prefix of it, same query parameters in any order.
      const u = canonUrl(strict ? r.text : normalizeText(r.text, false))
      const list = urlIndex(seg).get(u.host)
      if (list !== undefined) {
        const hits: Hit[] = []
        for (const e of list) {
          const c = e.c
          const pathOK = c.path === u.path ||
            (u.query === '' && u.frag === '' && c.path.startsWith(u.path + '/'))
          const queryOK = u.query === '' || u.query === c.query
          const fragOK = u.frag === '' || u.frag === c.frag
          if (pathOK && queryOK && fragOK) hits.push(e.hit)
        }
        if (hits.length > 0) return { hits, form: u.host + u.path + (u.query ? '?' + u.query : ''), matchedBy: 'value' }
      }
      // Fallback for hosts the URL scanner does not recognise in the context
      // (e.g. "localhost:3000/api"): token-aligned text match, and the match
      // must not continue into a longer host or path ("example.com.evil.io").
      let form = normalizeText(r.text, strict)
      if (form.endsWith('/')) form = form.slice(0, -1)
      const hay = seg.ctx.normalized
      const hits = (textSearch(form, seg, strict, budget) ?? []).filter(([a, b]) => {
        const after = hay.charAt(b)
        const before = a > 0 ? hay.charAt(a - 1) : ''
        if ((after === '.' || after === '-') && /[\p{L}\p{N}]/u.test(hay.charAt(b + 1))) return false
        if (after === '/' && /[\p{L}\p{N}]/u.test(hay.charAt(b + 1)) && (u.query !== '' || u.frag !== '')) return false
        return before !== '-' && before !== '.'
      })
      return hits.length > 0 ? { hits, form, matchedBy: 'exact' } : null
    }
    case 'citation': {
      const forms = [normalizeText(r.text, strict)]
      // HARDENING(F14): "according to the incident report" is supported by a
      // context headed "Incident report INC-2291" — the article is not part
      // of the source's name.
      const bare = r.text.replace(/^(?:the|a|an|this|that|our|your|their)\s+/i, '')
      if (bare !== r.text && bare.length > 2) forms.push(normalizeText(bare, strict))
      for (const form of forms) {
        const hits = textSearch(form, seg, strict, budget, { pluralTolerant: true, prefixTolerant: true })
        if (hits) return { hits, form, matchedBy: 'exact' }
      }
      return null
    }
    case 'proper_noun': {
      const forms = [normalizeText(r.text, strict)]
      // sentence-initial span: the first word may be an ordinary opener
      if (r.initial === true) {
        const sp = r.text.search(/\s/)
        if (sp > 0) forms.push(normalizeText(r.text.slice(sp + 1), strict))
      }
      // Hebrew / Arabic: the output may carry a one-letter prefix the context lacks
      if (isUncasedText(r.text)) {
        const t = forms[0]!
        if ([...t].length >= 4 && UNCASED_PREFIX.includes(t.charAt(0))) forms.push(t.slice(1))
      }
      for (const form of forms) {
        const hits = textSearch(form, seg, strict, budget, { pluralTolerant: true, prefixTolerant: true })
        if (hits) return { hits, form, matchedBy: 'exact' }
      }
      return null
    }
  }
  return null
}

const UNCASED_PREFIX = 'והבלמשכ'

function isUncasedText(t: string): boolean {
  const cc = t.charCodeAt(0)
  return (cc >= 0x05d0 && cc <= 0x05ea) || (cc >= 0x0620 && cc <= 0x06d3)
}

const SPACED_UNCASED_WORD = /[\u{05D0}-\u{05EA}\u{0620}-\u{064A}]{3,}/gu

function lexicalOverlap(
  output: string,
  trusted: ReadySegment[],
  strict: boolean,
  budget: Budget,
): { found: number; total: number } | null {
  if (!/[^\x00-\x7F]/.test(output)) return null
  const words = new Set<string>()
  for (const m of output.matchAll(SPACED_UNCASED_WORD)) {
    if (!isUncasedStop(m[0])) words.add(m[0])
    if (words.size >= 60) break
  }
  if (words.size === 0) return null
  let found = 0
  for (const w of words) {
    const forms = [w]
    if (w.length >= 4 && UNCASED_PREFIX.includes(w.charAt(0))) forms.push(w.slice(1))
    if (w.length >= 5 && UNCASED_PREFIX.includes(w.charAt(0)) && UNCASED_PREFIX.includes(w.charAt(1))) forms.push(w.slice(2))
    const hit = forms.some(f => trusted.some(seg =>
      findHits(normalizeText(f, strict), seg.ctx, { tokenBoundary: true, prefixTolerant: true, pluralTolerant: false, maxHits: 1, budget }).length > 0))
    if (hit) found++
  }
  return { found, total: words.size }
}

function countUnspacedUncased(s: string): number {
  if (!/[^\x00-\x7F]/.test(s)) return 0
  const m = s.match(/[^\P{Lo}\u{05D0}-\u{05EA}\u{0620}-\u{064A}\u{0671}-\u{06D3}]/gu)
  return m === null ? 0 : m.length
}

// HARDENING(F15): SHOR grounds entities, not claims — "Alice approved the
// transfer to Bob" is GROUNDED by "Bob refused the transfer; Alice was not
// consulted". That is a design limit. Two cheap, deterministic, ADVISORY
// signals are computed (they never change `level`; they change `flagForReview`
// only under `strictSignals: true`):
//   cooccurrenceScore  — of the adjacent pairs of found entities that share an
//                        output sentence, the fraction that also share at least
//                        one context sentence. Low = facts recombined from
//                        distant places.
//   polarity_mismatch  — the output sentence carries no negation cue, but every
//                        context sentence containing the entity does (or the
//                        reverse).
function relationSignals(
  output: string,
  raws: RawEntity[],
  entities: Entity[],
  hitInfo: Array<{ seg: ReadySegment; hits: Hit[] } | null>,
  signals: HallucinationSignal[],
): number | null {
  const sentences = splitSentencesOriginal(output)
  let sIdx = 0
  let pairs = 0
  let together = 0
  let prev: { sentence: number; set: Set<string> } | null = null // { sentence, set }
  let polarity = 0
  for (let i = 0; i < raws.length; i++) {
    const info = hitInfo[i]
    if (info === null || !entities[i]!.found) continue
    const r = raws[i]!
    while (sIdx < sentences.length && sentences[sIdx]![1] <= r.start) sIdx++
    const ctx = info.seg.ctx
    const set = new Set<string>()
    for (const h of info.hits.slice(0, 50)) {
      const si = sentenceIndexOf(ctx, h[0], h[1])
      if (si !== -1) set.add(`${info.seg.index}:${si}`)
    }
    if (prev !== null && prev.sentence === sIdx) {
      pairs++
      let shared = false
      for (const k of set) {
        if (prev.set.has(k)) {
          shared = true
          break
        }
      }
      if (shared) together++
    }
    prev = { sentence: sIdx, set }

    // Polarity is judged per CLAUSE (split at , ; : and dashes), so that
    // "47 customers signed up, but revenue was not disclosed" does not taint
    // the first clause.
    if (polarity < 20 && sIdx < sentences.length && info.hits.length <= 20) {
      const sent = sentences[sIdx]!
      const outNeg = hasNegation(clauseAround(output, r.start, r.end, sent[0], sent[1]))
      let neg = 0
      let seen = 0
      for (const h of info.hits) {
        const si = sentenceIndexOf(ctx, h[0], h[1])
        if (si === -1) continue
        const range = ctx.sentenceRanges[si]!
        seen++
        if (hasNegation(clauseAround(ctx.normalized, h[0], h[1], range[0], range[1]))) neg++
      }
      if (seen > 0 && ((!outNeg && neg === seen) || (outNeg && neg === 0))) {
        polarity++
        signals.push({ kind: 'polarity_mismatch', text: entities[i]!.text })
      }
    }
  }
  return pairs === 0 ? null : together / pairs
}

const CLAUSE_BREAK = ',;:\u{2014}\u{2013}'

function clauseAround(s: string, start: number, end: number, lo: number, hi: number): string {
  let a = start
  while (a > lo && start - a < 400 && !CLAUSE_BREAK.includes(s.charAt(a - 1))) a--
  let b = end
  while (b < hi && b - end < 400 && !CLAUSE_BREAK.includes(s.charAt(b))) b++
  return s.slice(a, b)
}

function buildExplanation(entities: Entity[], level: Level): string {
  if (level === 'GROUNDED') return 'All extracted entities verified in context.'
  if (level === 'INDETERMINATE') return 'No extractable entities in output.'
  const unfound = entities.filter(e => !e.found).slice(0, 3)
  if (unfound.length === 0) return 'Mixed grounding.'
  const parts = unfound.map(e => `${typeLabel(e.type)} '${e.text}'`)
  const list =
    parts.length === 1
      ? parts[0]
      : parts.length === 2
        ? `${parts[0]} and ${parts[1]}`
        : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`
  return `${list} not found in context.`
}

function typeLabel(t: EntityType): string {
  switch (t) {
    case 'number': return 'number'
    case 'date': return 'date'
    case 'identifier': return 'identifier'
    case 'quoted_string': return 'quoted string'
    case 'citation': return 'citation'
    case 'url': return 'URL'
    case 'proper_noun': return 'name'
  }
}

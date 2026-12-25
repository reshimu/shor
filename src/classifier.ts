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
  DateOrder,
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
  isUncasedNonName,
  scanPhones,
  scanIds,
  ID_SHAPE_RE,
  scanEmails,
  EMAIL_SHAPE_RE,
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
  FoldLimitError,
  IMPERATIVES,
  stripInvisible,
} from './utils.js'
import { scanAssertions, claimFamily, claimStems, successIn, keyEvidence, scanAssurances, hasNegation, COMPLETION_FAMILY, PROCESSED_FAMILY, GENERIC_SUCCESS, contradictionIn, negatedBefore } from './signals.js'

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
  numIdx?: Map<string, NumEntry[]>
  wordIdx?: Map<string, Hit[]>
  dateIdx?: Map<string, Array<{ y: number | null; order: 'mdy' | 'dmy' | undefined; hit: Hit }>>
  urlIdx?: Map<string, Array<{ c: CanonUrl; hit: Hit }>>
  /** HARDENING(I-11): lowercased e-mail address → hits */
  emailIdx?: Map<string, Hit[]>
  /** HARDENING(R3-6): year → whether it occurs in this segment */
  years?: Map<number, boolean>
  /** HARDENING(R3-5/R3-12): national digits (and the last 7 of a 10-digit number) → phones */
  phoneIdx?: Map<string, Array<{ cc: string; hit: Hit }>>
  /** HARDENING(R3-10/R3-12): id text → hits, and id numeric tail → hits */
  idIdx?: { byText: Map<string, Hit[]>; byTail: Map<string, Hit[]> }
  lenient?: NormalizedContext
  /** HARDENING(R-H2): case-preserving view for the URL text fallback. */
  cased?: NormalizedContext
}

// HARDENING(R-H3/R-M2): one context number with what qualifies its value.
interface NumEntry {
  hit: Hit
  cur: string
  pct: boolean
  mu: string
  range: string
  /** the year of an ISO date: matches a bare output number only */
  iso: boolean
}

interface LookupEnv {
  strict: boolean
  budget: Budget
  dateOrder: DateOrder
  maxContext: number
}
// A segment whose normalized view has been built.
type ReadySegment = Segment & { ctx: NormalizedContext }

interface LookupResult {
  hits: Hit[]
  form: string
  matchedBy: 'exact' | 'value'
  unitUnverified?: boolean
  /** HARDENING(R3-6): matched a context date that states no year */
  yearUnverified?: boolean
}

type BaseResult = Pick<ClassifyResult, 'level' | 'score' | 'entities' | 'explanation' | 'flagForReview'>

// HARDENING(F27): fail-closed size limits (all overridable through options).
const DEFAULT_MAX_INPUT_LENGTH = 200_000 // output, UTF-16 units
const DEFAULT_MAX_CONTEXT_LENGTH = 2_000_000 // context (all segments together)
const DEFAULT_MAX_ENTITIES = 1_000
const LOOKUP_BUDGET = 20_000_000 // character comparisons spent on rejected candidates
// HARDENING(F05): an INDETERMINATE output at least this long is "non-trivial".
const DEFAULT_INDETERMINATE_FLAG_LENGTH = 280
// HARDENING(R-M5): segments and per-segment overhead (UTF-16 units).
const DEFAULT_MAX_SEGMENTS = 1_000
const SEGMENT_OVERHEAD = 64
// HARDENING(R-L2): minimum Hebrew/Arabic content words for low_lexical_overlap.
const MIN_OVERLAP_WORDS = 8
const VALID_TYPES: ReadonlySet<EntityType> = new Set<EntityType>(['proper_noun', 'identifier', 'number', 'date', 'quoted_string', 'citation', 'url'])

export function classify(input: ClassifyInput): ClassifyResult {
  // HARDENING(F17): never throw on malformed input. An interceptor that throws
  // either crashes the loop or — worse — is wrapped in a catch that lets the
  // action through. Anything unusable is INDETERMINATE *and flagged*.
  // HARDENING(R-L4): the input and options are copied ONCE, own properties
  // only, inside try/catch. A Proxy or throwing getter used to escape as an
  // exception, a getter could return different values on each read, and
  // inherited (prototype-polluted) properties such as `trusted = false` or
  // `flagIndeterminate = 'never'` took effect.
  let snap: InputSnapshot | ClassifyResult
  try {
    snap = snapshotInput(input)
  } catch {
    return failClosed('invalid_input', 'Invalid input: reading the input or its options threw.')
  }
  if (!('opts' in snap)) return snap
  try {
    return classifySnapshot(snap)
  } catch (e) {
    // HARDENING(R-M4): the context fold passed its size budget.
    if (e instanceof FoldLimitError) {
      return failClosed('input_too_large', `Folded context exceeds maxContextLength=${snap.opts.maxContextLength ?? DEFAULT_MAX_CONTEXT_LENGTH}; not classified.`)
    }
    return failClosed('invalid_input', 'Input could not be classified.')
  }
}

// HARDENING(R-L4): a plain, own-property copy of everything classify reads.
interface InputSnapshot {
  output: string
  segments: Segment[]
  hasSegs: boolean
  segWarnings: HallucinationSignal[]
  opts: ClassifyOptions
}

function own(o: unknown, k: string): unknown {
  if (o === null || (typeof o !== 'object' && typeof o !== 'function')) return undefined
  return Object.prototype.hasOwnProperty.call(o, k) ? (o as Record<string, unknown>)[k] : undefined
}

// HARDENING(R3-8): read a documented property once, own or inherited, so a
// class instance with getters (`get output()`) or `Object.create(defaults)`
// options work. A value found only on Object.prototype / Array.prototype /
// Function.prototype is ignored (prototype pollution must not set options or
// supply text). The prototype walk is bounded (a Proxy can fake endless
// prototypes); a throwing trap or getter propagates to classify's fail-closed
// catch.
const BUILTIN_PROTOS: ReadonlySet<unknown> = new Set([Object.prototype, Array.prototype, Function.prototype])

function readProp(o: unknown, k: string): unknown {
  if (o === null || (typeof o !== 'object' && typeof o !== 'function')) return undefined
  if (Object.prototype.hasOwnProperty.call(o, k)) return (o as Record<string, unknown>)[k]
  if (!(k in (o as object))) return undefined
  let p: unknown = Object.getPrototypeOf(o)
  for (let hops = 0; p !== null && hops < 64; hops++) {
    if (Object.prototype.hasOwnProperty.call(p, k)) {
      return BUILTIN_PROTOS.has(p) ? undefined : (o as Record<string, unknown>)[k]
    }
    p = Object.getPrototypeOf(p)
  }
  return undefined
}

function ownStrings(v: unknown, max: number): string[] | undefined {
  if (typeof v === 'string') return [v]
  if (!Array.isArray(v)) return undefined
  const n = Math.min(Number(own(v, 'length')) || 0, max)
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    const w = own(v, String(i))
    if (typeof w === 'string') out.push(w)
  }
  return out
}

const OPTION_KEYS = [
  'strict', 'minEntities', 'flagIndeterminate', 'indeterminateFlagLength', 'maxInputLength',
  'maxContextLength', 'maxEntities', 'strictSignals', 'claimFlag', 'dateOrder', 'maxSegments',
] as const

function snapshotInput(input: ClassifyInput): InputSnapshot | ClassifyResult {
  if (input === null || typeof input !== 'object') {
    return failClosed('invalid_input', 'Invalid input: expected { output, context }.')
  }
  // HARDENING(R3-8): input fields and documented option names are read once
  // each through readProp (own or class / Object.create inherited).
  const output: unknown = readProp(input, 'output')
  if (typeof output !== 'string') {
    return failClosed('invalid_input', 'Invalid input: output must be a string.')
  }
  const rawOpts = readProp(input, 'options')
  // null prototype: an inherited (polluted) key can never be read back
  const opts: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  if (rawOpts !== null && typeof rawOpts === 'object') {
    for (const k of OPTION_KEYS) {
      const v = readProp(rawOpts, k)
      if (v !== undefined) opts[k] = v
    }
    const et = readProp(rawOpts, 'entityTypes')
    if (et !== undefined && et !== null) opts.entityTypes = ownStrings(et, 64) ?? []
    const sw = readProp(rawOpts, 'stopwords')
    if (Array.isArray(sw)) opts.stopwords = ownStrings(sw, 100_000)
    const xs = readProp(rawOpts, 'extraStopwords')
    if (Array.isArray(xs)) opts.extraStopwords = ownStrings(xs, 100_000)
  }
  const o = opts as ClassifyOptions
  const maxSegments = positive(o.maxSegments, DEFAULT_MAX_SEGMENTS)
  const read = readSegments(readProp(input, 'context'), readProp(input, 'contextSegments'), maxSegments)
  if (read === 'too_many') {
    return failClosed('input_too_large', `contextSegments has more than maxSegments=${maxSegments} entries; not classified.`)
  }
  if (read === null) {
    return failClosed('invalid_input', 'Invalid input: context must be a string (or contextSegments an array of { text }).')
  }
  return { output, segments: read.segments, hasSegs: read.hasSegs, segWarnings: read.warnings, opts: o }
}

function classifySnapshot(snap: InputSnapshot): ClassifyResult {
  const output0 = snap.output
  const segments = snap.segments
  const opts = snap.opts
  const strict = Boolean(opts.strict)
  // HARDENING(R-F05): owner decision — completion claims are advisory by default.
  const claimFlag = opts.claimFlag === 'flag' ? 'flag' : 'advisory'
  // HARDENING(R-M3): how an ambiguous numeric date (4/3/2026) is read.
  const dateOrder: DateOrder = opts.dateOrder === 'mdy' || opts.dateOrder === 'dmy' ? opts.dateOrder : 'either'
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
  // HARDENING(R-M5): every segment is charged a fixed overhead, so a flood of
  // empty segments counts against maxContextLength too.
  let ctxLen = 0
  for (const seg of segments) ctxLen += seg.text.length + (seg.index >= 0 ? SEGMENT_OVERHEAD : 0)
  if (ctxLen > maxContext) {
    return failClosed('input_too_large', `Context length ${ctxLen} exceeds maxContextLength=${maxContext}; not classified.`)
  }
  if (typeFilter === null) {
    return failClosed('config_error', 'options.entityTypes contains no valid entity type; nothing can be checked.')
  }

  // HARDENING(F08): fold compatibility forms / zero-width characters first.
  // HARDENING(R-M4): the fold aborts as soon as it passes maxInputLength.
  const output = foldOutput(output0, maxInput)
  if (output === null) {
    return failClosed('input_too_large', `Folded output exceeds maxInputLength=${maxInput}; not classified.`)
  }
  const raw = extract(output, stopwords, functionWords)
  addTerms(raw, output)
  const filtered = filterByType(raw, typeFilter)
  const deduped = dedupe(filtered)
  if (deduped.length > maxEntities) {
    return failClosed('entity_cap_exceeded', `Output yields ${deduped.length} entities, above maxEntities=${maxEntities}; not classified.`)
  }

  // HARDENING(R-M4): the folded context shares one budget (FoldLimitError).
  let foldLeft = maxContext
  for (const seg of segments) {
    seg.ctx = buildNormalizedContext(seg.text, strict, foldLeft)
    foldLeft -= seg.ctx.normalized.length
  }
  // HARDENING(R-M5): an empty segment can ground nothing; skip it.
  const trusted = segments.filter(s => s.trusted && s.ctx!.normalized.length > 0) as ReadySegment[]
  const untrusted = segments.filter(s => !s.trusted && s.ctx!.normalized.length > 0) as ReadySegment[]
  const useRefs = snap.hasSegs
  const budget: Budget = { left: LOOKUP_BUDGET }
  const env: LookupEnv = { strict, budget, dateOrder, maxContext }
  // HARDENING(R-M5): with many segments, each entity is first looked up once
  // in the concatenation; only the segments holding a combined hit are then
  // searched individually (the per-segment lookup still decides).
  const trustedGroup = groupSegments(trusted, strict, maxContext)
  const untrustedGroup = groupSegments(untrusted, strict, maxContext)

  const signals: HallucinationSignal[] = [...snap.segWarnings]
  const entities: Entity[] = []
  // HARDENING(R4-4): entities that are advisory only (code the agent is
  // writing); they stay in `entities` with found:false but do not count.
  const advisory = new Set<Entity>()
  const protectedSpans = raw.filter(e => (e.type === 'quoted_string' && !e.text.startsWith('`')) || e.type === 'citation')
  const hitInfo: Array<{ seg: ReadySegment; hits: Hit[] } | null> = [] // per entity: { seg, hits } for the co-occurrence / polarity pass
  for (const r of deduped) {
    let res: LookupResult | null = null
    let where: ReadySegment | null = null
    if (r.obfuscated !== true) {
      const f = findInSegments(r, trusted, trustedGroup, env)
      if (f !== null) {
        res = f.res
        where = f.seg
      } else {
        const d = derivedTotal(r, output, trusted, deduped)
        const p = d === null ? approximateMatch(r, output, trusted) ?? approximateQuantity(r, output, trusted) : null
        const q = d === null && p === null ? derivedPercent(r, output, deduped, trusted, trustedGroup, env) : null
        const hit = d ?? p ?? q
        if (hit !== null) {
          res = hit.res
          where = hit.seg
          signals.push({ kind: d !== null ? 'derived_total' : p !== null ? 'approximate_match' : 'derived_percent', text: r.text })
        }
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
      if (res.yearUnverified) signals.push({ kind: 'year_unverified', text: r.text })
    } else if (r.obfuscated === true) {
      // HARDENING(R-H1): never looked up; always flagged (see below).
      signals.push({ kind: 'obfuscated_entity', text: r.text })
    } else {
      // HARDENING(F18): an entity that only an UNTRUSTED segment contains
      // (the agent's own earlier message, an unverified tool result) is not
      // grounded — but say where it came from.
      const u = findInSegments(r, untrusted, untrustedGroup, env)
      if (u !== null) {
        ent.sourceRef = { index: u.seg.index, source: u.seg.source, trusted: false }
        signals.push({ kind: 'untrusted_source_only', text: r.text })
      }
      // HARDENING(R4-4): code the agent is describing or writing
      // ("Switching to Math.ceil", "added an res.ok check") is not a claim
      // about the context: `identifier_unverified`, advisory.
      if (codeAdvisory(r, protectedSpans)) {
        advisory.add(ent)
        if (signals.length < 200) signals.push({ kind: 'identifier_unverified', text: r.text })
      } else if (signals.length < 200 && ent.sourceRef === undefined) signals.push({ kind: 'ungrounded_entity', text: r.text })
    }
    entities.push(ent)
    hitInfo.push(res !== null ? { seg: where!, hits: res.hits } : null)
  }

  // HARDENING(F05): completion claims with nothing behind them.
  // HARDENING(R-F05): evidence inside a negated clause ("not deployed: tests
  // red", "ERROR: email not sent") no longer counts, and a generic success
  // marker (ok, 200, succeeded, saved, ...) supports a generic completion claim
  // ("Done.", "Task complete.") — never a specific one ("sent").
  // HARDENING(I-04): run at every level. A claim whose only evidence is
  // negated or contradicted is a `contradicted_claim` and flags regardless of
  // claimFlag (contradiction is evidence, not a bare claim).
  const assertionSignals: string[] = []
  let contradictedClaims = 0
  for (const a of scanAssertions(output)) {
    const words: ReadonlyArray<string> = a.family === COMPLETION_FAMILY || a.family === PROCESSED_FAMILY
      ? [...claimFamily(a.family), ...GENERIC_SUCCESS]
      : claimFamily(a.family)
    let status: 'clean' | 'contradicted' | 'none' = 'none'
    for (const seg of trusted) {
      // HARDENING(R4-1): the user's request and the system prompt state what
      // should happen, never what did ("Make the test suite pass" grounded
      // "All 58 tests pass"). Such segments supply no completion evidence
      // (and no contradiction); only tool / result / unlabelled text does.
      if (isInstructionSource(seg)) continue
      const view = lenientView(seg, maxContext)
      for (const w of words) {
        const st = evidenceStatus(normalizeText(w, false), view, budget)
        if (st === 'clean') {
          status = 'clean'
          break
        }
        if (st === 'contradicted') status = 'contradicted'
      }
      // HARDENING(L2-7): "deploy 4.2.0: success" evidences "deployed", and
      // "deploy 4.2.0: rolled back" contradicts it.
      if (status !== 'clean') status = stemStatus(a.family, view, budget) ?? status
      if (status !== 'clean') status = keyEvidence(claimFamily(a.family), seg.ctx.original, claimStems(a.family)) ?? status
      if (status === 'clean') break
    }
    // HARDENING(L2-7): no evidence by word: a trusted sentence about the same
    // thing that reports a failure ("backup job 8812: exit code 1") contradicts
    // "The nightly backup completed successfully".
    if (status === 'none' && !contradictionIn(a.sentence) && !hasNegation(a.sentence)) {
      const topics = topicWords(a.sentence)
      for (const seg of topics.length > 0 ? trusted : []) {
        if (isInstructionSource(seg)) continue
        const st = topicStatus(topics, lenientView(seg, maxContext), budget)
        // "exit code 0" about the same job supports "completed", not "sent"
        if (st === 'clean' && a.family === COMPLETION_FAMILY) status = 'clean'
        else if (st === 'contradicted') status = 'contradicted'
        if (st !== null) break
      }
    }
    if (status !== 'clean') {
      assertionSignals.push(a.term)
      if (status === 'contradicted') {
        contradictedClaims++
        signals.push({ kind: 'contradicted_claim', text: a.term })
      } else signals.push({ kind: 'unsupported_assertion', text: a.term })
    }
  }

  // HARDENING(L6-12): "certified nut-free", "no cancellation fee", "your appointment
  // is confirmed" carry no number or name to check, and are the statements people act on.
  const facts = trusted.filter(seg => !isInstructionSource(seg)).map(seg => seg.ctx.original)
  for (const a of scanAssurances(output, facts)) {
    assertionSignals.push(a.term)
    if (a.contradicted) {
      contradictedClaims++
      signals.push({ kind: 'contradicted_claim', text: a.term })
    } else signals.push({ kind: 'unsupported_assertion', text: a.term })
  }

  // HARDENING(F03): prose in scripts without capital letters cannot be
  // entity-checked the usual way. Instead of waving it through:
  //  - Hebrew / Arabic (space-delimited): measure LEXICAL OVERLAP — the share
  //    of the output's content words that occur anywhere in trusted context
  //    (prefix-tolerant). A faithful summary scores high; a fabrication or an
  //    answer about something else scores low → `low_lexical_overlap`.
  //  - CJK, Thai, … (no word spacing): reported as `unverifiable_script`.
  // HARDENING(R-L2): a greeting or a one-line question ("שלום! איך אפשר
  // לעזור היום?") has nothing to ground; the signal needs >= 8 content words.
  const overlap = lexicalOverlap(output, trusted, strict, budget)
  if (overlap !== null && overlap.total >= MIN_OVERLAP_WORDS && overlap.found / overlap.total < 0.5) {
    signals.push({ kind: 'low_lexical_overlap', text: `${overlap.found} of ${overlap.total} Hebrew/Arabic content words occur in context.` })
  }
  const unspaced = countUnspacedUncased(output)
  if (unspaced >= 8) {
    signals.push({ kind: 'unverifiable_script', text: `${unspaced} letters in a script without capitalisation or word spacing; names in it are not extracted.` })
  }

  const cooccurrenceScore = relationSignals(output, deduped, entities, hitInfo, signals)

  // HARDENING(R4-4): advisory identifiers do not drive the level.
  const nTotal = entities.length - advisory.size
  const nFound = entities.filter(e => e.found).length
  const strictSignals = opts.strictSignals === true
  const signalFlag = strictSignals && signals.some(s =>
    s.kind === 'polarity_mismatch' || s.kind === 'unsupported_assertion' || s.kind === 'unit_unverified' ||
    s.kind === 'year_unverified' || s.kind === 'identifier_unverified')
  // HARDENING(R-F05): an unsupported completion claim flags only under
  // claimFlag 'flag' (or strictSignals, above).
  // HARDENING(I-04): ... now at every level, not only INDETERMINATE.
  const claimFlagged = claimFlag === 'flag' && assertionSignals.length > 0
  // HARDENING(R-H1): a hidden mark / format character is always flagged.
  // HARDENING(I-04): so is a contradicted completion claim.
  const alwaysFlag = signals.some(s => s.kind === 'obfuscated_entity') || contradictedClaims > 0

  if (nTotal < minEntities) {
    // HARDENING(F05/F06): INDETERMINATE is no longer silently unflagged. It is
    // flagged when the output is non-trivial: it asserts completion with no
    // evidence, it carries entities that were looked up and NOT found (below
    // minEntities), it is long, or it is in a script SHOR cannot check.
    // `flagIndeterminate: 'never'` restores the 0.1.1 behaviour.
    // HARDENING(R-M8): "long" alone no longer flags. A >= 280-char output is
    // flagged only when it carries digits or capitalised words that no entity
    // covered (specifics SHOR could not check).
    let flag = false
    if (flagIndeterminate === 'always') flag = true
    else if (flagIndeterminate === 'auto') {
      flag = claimFlagged ||
        nFound < nTotal ||
        (output.trim().length >= flagLen && hasUncheckedSpecifics(output, raw, stopwords, functionWords)) ||
        signals.some(s => s.kind === 'unverifiable_script' || s.kind === 'low_lexical_overlap' || s.kind === 'polarity_mismatch')
    }
    if (alwaysFlag || (signalFlag && flagIndeterminate !== 'never')) flag = true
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
    explanation: buildExplanation(entities.filter(e => !advisory.has(e)), level),
    flagForReview: level === 'PARTIAL' || level === 'UNGROUNDED' || signalFlag || alwaysFlag || claimFlagged,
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

// HARDENING(R-L3/R-L4/R-M5): own properties only, each read once. A segment is
// trusted only when `trusted` is absent/undefined or exactly `true`; any other
// value ('false', 0, 'no', null) makes it untrusted and adds an
// `invalid_input` signal. More than `maxSegments` entries fails closed before
// any segment is read.
// HARDENING(R4-4): an unfound identifier is advisory when it is the agent
// describing code it writes with a language / runtime built-in ("Switching to
// Math.ceil", "added an res.ok check", "JSON.parse(body)", "fetch(url)"): a
// member or call on a well-known global (Math, JSON, console, Object, Promise,
// process, os, sys, ...) or on a conventional handler parameter (res, req,
// response, request, err, error, event). Narrow on purpose: an invented
// method on an object the context documents ("db.fetchAll()" when only
// db.query exists), a bare tool / function name ("get_user", "fake_function")
// and anything that looks like an external reference the user relies on -- a
// path ('/'), a URL, an e-mail, anything with a digit (versions, ids such as
// ORD-5000, commit hashes), a file name (package.json), or text inside a
// quotation or citation -- still count. A single backticked token is read the
// same way.
const BUILTIN_HEADS: ReadonlySet<string> = new Set([
  // JavaScript / TypeScript / Node / browser globals
  'Math', 'JSON', 'console', 'Object', 'Array', 'Number', 'String', 'Boolean', 'Promise', 'Date', 'RegExp',
  'Reflect', 'Symbol', 'Intl', 'Map', 'Set', 'WeakMap', 'BigInt', 'Buffer', 'process', 'window', 'document',
  'navigator', 'localStorage', 'sessionStorage', 'globalThis', 'URL', 'crypto', 'performance',
  // Python standard modules
  'os', 'sys', 're', 'math', 'json', 'time', 'datetime', 'itertools', 'functools', 'collections', 'pathlib',
  'subprocess', 'logging', 'random', 'typing', 'asyncio',
  // conventional request / response / error / event parameters
  'res', 'req', 'response', 'request', 'err', 'error', 'event', 'evt',
])
const BUILTIN_CALLS: ReadonlySet<string> = new Set([
  'fetch', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'parseInt', 'parseFloat', 'isNaN',
  'encodeURIComponent', 'decodeURIComponent', 'structuredClone', 'require', 'len', 'print', 'range', 'isinstance',
])
function codeAdvisory(r: RawEntity, protectedSpans: RawEntity[]): boolean {
  let text = r.text
  if (r.type === 'quoted_string') {
    if (!text.startsWith('`') || !text.endsWith('`') || text.length < 3) return false
    text = text.slice(1, -1)
    if (/\s/.test(text)) return false
  } else if (r.type !== 'identifier') return false
  if (/[/\\@:]|\p{Nd}/u.test(text)) return false
  const m =/^([A-Za-z_$][\w$]*)([.(])/.exec(text)
  if (m === null) return false
  const builtin = m[2] === '.' ? BUILTIN_HEADS.has(m[1]!) : BUILTIN_CALLS.has(m[1]!)
  if (!builtin) return false
  return !protectedSpans.some(q => q.start <= r.start && r.end <= q.end && q !== r)
}

function readSegments(
  context: unknown,
  cs: unknown,
  maxSegments: number,
): { segments: Segment[]; hasSegs: boolean; warnings: HallucinationSignal[] } | null | 'too_many' {
  const out: Segment[] = []
  const warnings: HallucinationSignal[] = []
  const hasSegs = cs !== undefined && cs !== null
  if (typeof context === 'string') {
    if (!hasSegs || context.length > 0) out.push({ text: context, trusted: true, source: 'context', index: -1 })
  } else if (!(hasSegs && (context === undefined || context === null))) {
    return null
  }
  if (hasSegs) {
    if (!Array.isArray(cs)) return null
    const n = Number(own(cs, 'length')) || 0
    if (n > maxSegments) return 'too_many'
    for (let i = 0; i < n; i++) {
      const s: unknown = own(cs, String(i))
      if (typeof s === 'string') {
        out.push({ text: s, trusted: true, source: undefined, index: i })
        continue
      }
      if (s === null || typeof s !== 'object') return null
      const text = readProp(s, 'text')
      if (typeof text !== 'string') return null
      // HARDENING(R3-8): an INHERITED `trusted` (class getter, prototype
      // property, polluted Object.prototype) was ignored and the segment
      // trusted. Any `trusted` reachable with `in` is now read once; unless it
      // is exactly `true` the segment is untrusted — an own `false` silently,
      // anything else (inherited, non-boolean) with an invalid_input signal.
      const isOwn = Object.prototype.hasOwnProperty.call(s, 'trusted')
      const has = isOwn || 'trusted' in s
      const t = has ? (s as Record<string, unknown>).trusted : undefined
      const trusted = !has || t === true || (isOwn && t === undefined)
      if (!trusted && !(isOwn && t === false) && warnings.length < 20) {
        warnings.push({ kind: 'invalid_input', text: `contextSegments[${i}].trusted is ${isOwn ? 'not a boolean' : 'inherited and not true'}; segment treated as untrusted.` })
      }
      const source = readProp(s, 'source')
      out.push({ text, trusted, source: typeof source === 'string' ? source : undefined, index: i })
    }
  }
  return { segments: out, hasSegs, warnings }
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
// HARDENING(R-H3/R-M2): a number entry keeps what qualifies its value —
// currency, percent, measurement unit, range — and phone numbers, ids glued to
// "LETTERS-", zip codes after a state code and ISO-date parts are not indexed
// as standalone numbers (the ISO year is kept as a bare-year entry).
function numberIndex(seg: ReadySegment): Map<string, NumEntry[]> {
  if (seg.numIdx === undefined) {
    const idx = new Map<string, NumEntry[]>()
    const hay = seg.ctx.normalized
    for (const t of scanNumberTokens(hay, true)) {
      if (t.key === null || t.key === undefined) continue
      if (isZipAfterState(seg.ctx, t.start, t.key)) continue
      const e: NumEntry = {
        hit: [t.start, t.end],
        cur: t.cur ?? '',
        pct: t.percent,
        mu: t.mu ?? '',
        range: t.range ?? '',
        iso: t.iso === true,
      }
      const l = idx.get(t.key)
      if (l === undefined) idx.set(t.key, [e])
      else if (l.length < 1000) l.push(e)
    }
    seg.numIdx = idx
  }
  return seg.numIdx
}

const US_STATES: ReadonlySet<string> = new Set([
  'al', 'ak', 'az', 'ar', 'ca', 'co', 'ct', 'de', 'fl', 'ga', 'hi', 'id', 'il', 'in', 'ia', 'ks',
  'ky', 'la', 'me', 'md', 'ma', 'mi', 'mn', 'ms', 'mo', 'mt', 'ne', 'nv', 'nh', 'nj', 'nm', 'ny',
  'nc', 'nd', 'oh', 'ok', 'or', 'pa', 'ri', 'sc', 'sd', 'tn', 'tx', 'ut', 'vt', 'va', 'wa', 'wv',
  'wi', 'wy', 'dc',
])

// "NJ 10001": two upper-case letters (in the ORIGINAL text) naming a US state,
// then a five-digit number.
function isZipAfterState(ctx: NormalizedContext, start: number, key: string): boolean {
  if (key.length !== 5 || start < 3) return false
  const hay = ctx.normalized
  if (hay.charAt(start - 1) !== ' ' || isWordChar(hay, start - 4)) return false
  const code = hay.slice(start - 3, start - 1)
  if (!US_STATES.has(code.toLowerCase())) return false
  const o = ctx.offsetMap[start - 3]
  return o !== undefined && /^[A-Z]{2}$/.test(ctx.original.slice(o, o + 2))
}

function isWordChar(s: string, i: number): boolean {
  return i >= 0 && /[\p{L}\p{N}_]/u.test(s.charAt(i))
}

function numMatch(r: RawEntity, e: NumEntry): boolean {
  if ((r.range ?? '') !== e.range) {
    // a range end matches only the same range ...
    // HARDENING(R3-4): ... or a lone number with a bound word on that side
    // ("up to 5" = the 5 of "3-5"; "at least 18" = the 18 of "18-65").
    if (r.range !== undefined || r.bound === undefined || e.range === '') return false
    const ends = e.range.split('..')
    if (ends[r.bound === 'lo' ? 0 : 1] !== r.key) return false
  }
  if (r.percent === true) return e.pct
  if (e.pct) return false // a bare number is not a percentage
  const rc = r.cur ?? ''
  const rm = r.mu ?? ''
  if (e.iso) return rc === '' && rm === '' // an ISO year grounds a bare year only
  if (rc !== '' && (e.mu !== '' || (e.cur !== '' && e.cur !== rc))) return false
  if (rm !== '' && (e.cur !== '' || (e.mu !== '' && e.mu !== rm))) return false
  return true
}

// HARDENING(R3-12): index entries whose text is the output date verbatim
// (reported as an exact match, as the text search did).
function dateIndexExact(seg: ReadySegment, form: string, r: RawEntity): Hit[] | null {
  const idx = dateIndex(seg)
  const hay = seg.ctx.normalized
  const out: Hit[] = []
  const seen = new Set<number>()
  for (const k of r.keys ?? []) {
    for (const e of idx.get(`${k.m}-${k.d}`) ?? []) {
      if (seen.has(e.hit[0]) || hay.slice(e.hit[0], e.hit[1]) !== form) continue
      seen.add(e.hit[0])
      out.push(e.hit)
    }
  }
  return out.length > 0 ? out.sort((a, b) => a[0] - b[0]) : null
}

// HARDENING(R3-6): does the year occur in the segment (not inside a longer
// digit run)? Cached per segment and year.
function yearInSegment(seg: ReadySegment, y: number): boolean {
  if (seg.years === undefined) seg.years = new Map()
  let v = seg.years.get(y)
  if (v === undefined) {
    v = new RegExp(`(?<!\\d)${y}(?!\\d)`).test(seg.ctx.normalized)
    seg.years.set(y, v)
  }
  return v
}

// HARDENING(R3-5/R3-12): phone numbers compared by digits through an index
// (999 phones against 220k near-miss phones took 1.1 s as text searches).
function phoneIndex(seg: ReadySegment): Map<string, Array<{ cc: string; hit: Hit }>> {
  if (seg.phoneIdx === undefined) {
    const idx = new Map<string, Array<{ cc: string; hit: Hit }>>()
    const add = (k: string, cc: string, hit: Hit): void => {
      const l = idx.get(k)
      if (l === undefined) idx.set(k, [{ cc, hit }])
      else if (l.length < 1000) l.push({ cc, hit })
    }
    for (const p of scanPhones(seg.ctx.normalized)) {
      const hit: Hit = [p.start, p.end]
      // "555-0100" is still grounded by "(212) 555-0100"
      if (p.national.length === 7) add('7:' + p.national, p.cc, hit)
      else add(p.national, p.cc, hit)
      if (p.national.length === 10) add('7:' + p.national.slice(3), p.cc, hit)
    }
    seg.phoneIdx = idx
  }
  return seg.phoneIdx
}

function lookupPhone(r: RawEntity, seg: ReadySegment): Hit[] | null {
  const nat = r.phone!
  const cc = r.phoneCc ?? ''
  const list = phoneIndex(seg).get(nat.length === 7 ? '7:' + nat : nat) ?? []
  const hits = list.filter(e => cc === '' || e.cc === '' || e.cc === cc).map(e => e.hit)
  // a context that writes the number as bare digits ("phone: 2125550100")
  if (hits.length === 0 && nat.length >= 10) {
    for (const e of numberIndex(seg).get(nat) ?? []) {
      if (e.cur === '' && !e.pct && e.mu === '' && e.range === '') hits.push(e.hit)
    }
  }
  return hits.length > 0 ? hits : null
}

// HARDENING(R3-10/R3-12): "ORD-5000"-shaped ids through an index, plus their
// numeric tails for a bare number named by an id noun.
function idIndex(seg: ReadySegment): { byText: Map<string, Hit[]>; byTail: Map<string, Hit[]> } {
  if (seg.idIdx === undefined) {
    const byText = new Map<string, Hit[]>()
    const byTail = new Map<string, Hit[]>()
    const add = (m: Map<string, Hit[]>, k: string, hit: Hit): void => {
      const l = m.get(k)
      if (l === undefined) m.set(k, [hit])
      else if (l.length < 1000) l.push(hit)
    }
    for (const t of scanIds(seg.ctx.normalized)) {
      add(byText, t.text, [t.start, t.end])
      add(byTail, t.digits, [t.end - t.digits.length, t.end])
    }
    seg.idIdx = { byText, byTail }
  }
  return seg.idIdx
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

function dateIndex(seg: ReadySegment): Map<string, Array<{ y: number | null; order: 'mdy' | 'dmy' | undefined; hit: Hit }>> {
  if (seg.dateIdx === undefined) {
    const idx = new Map<string, Array<{ y: number | null; order: 'mdy' | 'dmy' | undefined; hit: Hit }>>()
    for (const t of scanDates(seg.ctx.normalized, true)) {
      for (const k of t.keys) {
        const key = `${k.m}-${k.d}`
        const l = idx.get(key)
        const e = { y: k.y, order: k.order, hit: [t.start, t.end] as Hit }
        if (l === undefined) idx.set(key, [e])
        else if (l.length < 1000) l.push(e)
      }
    }
    seg.dateIdx = idx
  }
  return seg.dateIdx
}

// HARDENING(R-H2): context URLs are scanned in the RAW segment text (the
// lenient view is lowercased and accent-folded, so "paypál.com" became
// "paypal.com") and their hits mapped into normalized coordinates.
function urlIndex(seg: ReadySegment): Map<string, Array<{ c: CanonUrl; hit: Hit }>> {
  if (seg.urlIdx === undefined) {
    const idx = new Map<string, Array<{ c: CanonUrl; hit: Hit }>>()
    for (const t of scanUrls(seg.text)) {
      const c = canonUrl(t.text)
      const l = idx.get(c.host)
      const e = { c, hit: toNormalizedHit(seg.ctx, t.start, t.end) }
      if (l === undefined) idx.set(c.host, [e])
      else if (l.length < 1000) l.push(e)
    }
    seg.urlIdx = idx
  }
  return seg.urlIdx
}

// HARDENING(I-11): e-mail addresses in the raw segment text, lowercased.
function emailIndex(seg: ReadySegment): Map<string, Hit[]> {
  if (seg.emailIdx === undefined) {
    const idx = new Map<string, Hit[]>()
    for (const t of scanEmails(seg.text)) {
      const k = t.text.toLowerCase()
      const l = idx.get(k)
      const hit = toNormalizedHit(seg.ctx, t.start, t.end)
      if (l === undefined) idx.set(k, [hit])
      else if (l.length < 1000) l.push(hit)
    }
    seg.emailIdx = idx
  }
  return seg.emailIdx
}

// HARDENING(R-M5): the segments concatenated into one lookup view.
interface SegmentGroup {
  all: ReadySegment
  /** start offset of each segment's text inside all.text */
  starts: number[]
}
const GROUP_MIN = 8
const GROUP_SEP = '\n\u0000\n'

function groupSegments(segs: ReadySegment[], strict: boolean, cap: number): SegmentGroup | null {
  if (segs.length < GROUP_MIN) return null
  const starts: number[] = []
  let pos = 0
  for (const seg of segs) {
    starts.push(pos)
    pos += seg.text.length + GROUP_SEP.length
  }
  const text = segs.map(x => x.text).join(GROUP_SEP)
  const all: ReadySegment = { text, trusted: true, source: undefined, index: -2, ctx: buildNormalizedContext(text, strict, cap + segs.length * GROUP_SEP.length) }
  return { all, starts }
}

function findInSegments(
  r: RawEntity,
  segs: ReadySegment[],
  group: SegmentGroup | null,
  env: LookupEnv,
): { res: LookupResult; seg: ReadySegment } | null {
  let order: ReadySegment[] = segs
  if (group !== null) {
    const c = lookupEntity(r, group.all, env)
    if (c === null) return null // not in the concatenation → in no single segment
    const picked: ReadySegment[] = []
    const seen = new Set<number>()
    for (const h of c.hits) {
      const o = group.all.ctx.offsetMap[h[0]]
      if (o === undefined) continue
      let lo = 0
      let hi = group.starts.length - 1
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (group.starts[mid]! <= o) lo = mid
        else hi = mid - 1
      }
      if (!seen.has(lo)) {
        seen.add(lo)
        picked.push(segs[lo]!)
        if (picked.length >= 16) break
      }
    }
    order = picked
  }
  // HARDENING(R3-6): a match that carries an advisory doubt (unit / year
  // unverified) is kept as a fallback while later segments are searched for
  // a clean one.
  let weak: { res: LookupResult; seg: ReadySegment } | null = null
  for (const seg of order) {
    const res = lookupEntity(r, seg, env)
    if (res === null) continue
    if (res.yearUnverified !== true && res.unitUnverified !== true) return { res, seg }
    weak ??= { res, seg }
  }
  return weak
}

// original [a, b) → normalized [x, y) through the monotonic offset map
function toNormalizedHit(ctx: NormalizedContext, a: number, b: number): Hit {
  const map = ctx.offsetMap
  let lo = 0
  let hi = map.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((map[mid] as number) < a) lo = mid + 1
    else hi = mid
  }
  const x = lo
  hi = map.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((map[mid] as number) < b) lo = mid + 1
    else hi = mid
  }
  return [x, Math.max(x, lo)]
}

// Assertion evidence is always matched case-insensitively.
function lenientView(seg: ReadySegment, cap: number): NormalizedContext {
  if (seg.lenient === undefined) {
    seg.lenient = seg.ctx.normalized === seg.ctx.normalized.toLowerCase()
      ? seg.ctx
      : buildNormalizedContext(seg.text, false, cap)
  }
  return seg.lenient
}

// HARDENING(R-H2): case-preserving view (URL text fallback).
function casedView(seg: ReadySegment, strict: boolean, cap: number): NormalizedContext {
  if (strict) return seg.ctx
  if (seg.cased === undefined) seg.cased = buildNormalizedContext(seg.text, true, cap)
  return seg.cased
}

// HARDENING(R-F05): evidence that sits in a negated clause ("not deployed:
// tests red", "ERROR: email not sent", "\"ok\": false") does not count.
// HARDENING(I-04): each evidence hit is 'clean', or 'contradicted' when the
// word itself is negated ("not sent", "sent": false) or its sentence (within
// 200 characters) carries an un-neutralised failure cue ("46 passed, 12
// failed", "refund declined", "status: queued"). Round 2 discarded a hit on
// any negation in its clause ("sent (not opened yet)"), which was too broad
// once a contradiction flags. Returns the best status over all hits.
// HARDENING(R4-1): a segment labelled as the user's request or the system
// prompt (source 'user' / 'system', optionally 'user:...' / 'system:...').
function isInstructionSource(seg: ReadySegment): boolean {
  if (seg.index < 0 || seg.source === undefined) return false
  const src = seg.source.trim().toLowerCase()
  return src === 'user' || src === 'system' || src.startsWith('user:') || src.startsWith('system:')
}

// HARDENING(R4-1): words that make a clause a request, instruction or intent
// rather than a reported result, when they occur among the last four words
// before the evidence word ("should be deployed", "I need you to send",
// "will be merged", "going to be released", "once it is done").
const REQUEST_WORDS: ReadonlySet<string> = new Set([
  'please', 'pls', 'kindly', 'should', 'must', 'shall', 'need', 'needs', 'want', 'wants', 'will', 'would',
  'could', 'can', 'may', 'might', 'going', 'if', 'once', 'until', 'unless', 'whether', 'ensure', "let's",
])
// ... or that open the clause ("Please ...", "Can you ...", "I need you to ...").
const REQUEST_OPENER_RE = /^(?:please|pls|kindly|can you|could you|would you|will you|i need you|i want you|i'd like you|we need|you should|you must|you need|let's|make sure|ensure|remember to|don't forget)(?![\p{L}])/u
// A clause opened by a base-form verb followed by its object is an imperative
// ("Make the test suite pass", "Complete the form", "Get it done"). The object
// word is required so that status lines ("Build succeeded", "Deploy
// completed", "Test passed") are not read as commands.
const IMPERATIVE_VERBS: ReadonlySet<string> = new Set([
  'make', 'get', 'have', 'let', 'draft', 'write', 'create', 'send', 'email', 'mail', 'deliver', 'submit',
  'notify', 'deploy', 'release', 'publish', 'ship', 'launch', 'merge', 'push', 'commit', 'save', 'upload',
  'generate', 'record', 'log', 'update', 'edit', 'modify', 'configure', 'install', 'migrate', 'rename',
  'delete', 'remove', 'purge', 'wipe', 'cancel', 'revoke', 'fix', 'resolve', 'patch', 'repair', 'verify',
  'confirm', 'validate', 'test', 'run', 'approve', 'authorize', 'authorise', 'pay', 'transfer', 'refund',
  'wire', 'process', 'issue', 'execute', 'complete', 'finish', 'do', 'open', 'add', 'check', 'go', 'move',
  'post', 'reply', 'mark', 'set', 'change', 'build', 'restart', 'clean', 'tidy', 'prepare', 'book',
  'schedule', 'reschedule', 'file', 'note', 'pull', 'rerun',
])
const IMPERATIVE_OBJECTS: ReadonlySet<string> = new Set([
  'the', 'a', 'an', 'this', 'that', 'these', 'those', 'my', 'your', 'our', 'their', 'his', 'her', 'its',
  'it', 'them', 'all', 'every', 'each', 'sure', 'up', 'me', 'us', 'him',
])
// A leading "Label:" ("Assignment:", "Task:", "User:") or list marker is
// skipped before the opener / imperative tests.
const CLAUSE_LEAD_RE = /^(?:\s|[-*\u{2022}>#]|\d{1,3}[.)])*(?:\p{L}[\p{L} ]{0,30}:\s*)?/u
const CLAUSE_WORD_RE = /[\p{L}']+/gu

// HARDENING(R4-1): is the evidence hit [a, b) part of a request / instruction /
// intent / question rather than a reported result? `s` is lowercased.
function requestClause(s: string, a: number, b: number, view: NormalizedContext): boolean {
  const si = sentenceIndexOf(view, a, b)
  const range = si === -1 ? null : view.sentenceRanges[si]!
  if (range !== null && s.slice(range[0]!, range[1]!).trimEnd().endsWith('?')) return true
  // clause start: back to a '.', ';' or the sentence start (a ',' does not end
  // an imperative: "Make the tests pass, then open a PR").
  const floor = Math.max(range !== null ? range[0]! : 0, a - 200)
  let lo = a
  while (lo > floor && s.charAt(lo - 1) !== '.' && s.charAt(lo - 1) !== ';') lo--
  const clause = s.slice(lo, a)
  const words = clause.match(CLAUSE_WORD_RE) ?? []
  const last = words.slice(-4)
  if (last.some(w => REQUEST_WORDS.has(w))) return true
  const prev = last.length > 0 ? last[last.length - 1]! : ''
  const word = s.slice(a, b)
  // "to be deployed", "be merged"; "to pass" / "to complete" (infinitive)
  if (prev === 'be' || (prev === 'to' && (word === 'pass' || word === 'complete'))) return true
  const lead = CLAUSE_LEAD_RE.exec(clause)
  const body = lead !== null ? clause.slice(lead[0].length) : clause
  if (REQUEST_OPENER_RE.test(body)) return true
  const bw = body.match(CLAUSE_WORD_RE) ?? []
  // the clause verb with its object before the evidence word ...
  if (bw.length >= 2 && IMPERATIVE_VERBS.has(bw[0]!) && IMPERATIVE_OBJECTS.has(bw[1]!)) return true
  // ... or the evidence word itself is the verb: "Complete the form"
  if (bw.length === 0 && IMPERATIVE_VERBS.has(word)) {
    const next = /^[ \t]{1,3}([\p{L}']+)/u.exec(s.slice(b, b + 24))
    if (next !== null && IMPERATIVE_OBJECTS.has(next[1]!)) return true
  }
  return false
}

function evidenceStatus(word: string, view: NormalizedContext, budget: Budget): 'clean' | 'contradicted' | 'none' {
  const hits = findHits(word, view, { tokenBoundary: true, maxHits: 50, budget })
  const s = view.normalized
  let contradicted = false
  for (const [a, b] of hits) {
    // HARDENING(R4-1): a claim word inside a request / instruction / intent
    // ("Make the test suite pass", "should be deployed", "Can you send it?")
    // is neither evidence nor contradiction.
    if (requestClause(s, a, b, view)) continue
    let lo = a
    while (lo > 0 && a - lo < 200 && !CLAUSE_BREAK.includes(s.charAt(lo - 1)) && s.charAt(lo - 1) !== '.') lo--
    const prevWords = s.slice(lo, a).toLowerCase().match(/[\p{L}']+/gu) ?? []
    // a JSON / key=value flag right after the word: "ok": false, sent=false
    const tail = s.slice(b, b + 12)
    // HARDENING(R4-1): a determiner negation earlier in the clause negates
    // too: "No files have been created", "Nothing was deployed".
    if (negatedBefore(prevWords.slice(-3)) || prevWords.slice(-6).some(w => NEG_DETERMINERS.has(w)) ||
      /^["']?\s*[:=]\s*(?:false|0|null)\b/.test(tail)) {
      contradicted = true
      continue
    }
    const si = sentenceIndexOf(view, a, b)
    const range = si === -1 ? [a, b] : view.sentenceRanges[si]!
    const win = logLineWindow(view, Math.max(range[0]!, a - 200), Math.min(range[1]!, b + 200), a, b)
    if (contradictionIn(win)) {
      contradicted = true
      continue
    }
    return 'clean'
  }
  return contradicted ? 'contradicted' : 'none'
}

// HARDENING(L2-7): the sentence of a normalized hit, bounded like evidenceStatus.
function sentenceAround(view: NormalizedContext, a: number, b: number): string {
  const si = sentenceIndexOf(view, a, b)
  const range = si === -1 ? [a, b] : view.sentenceRanges[si]!
  return logLineWindow(view, Math.max(range[0]!, a - 200), Math.min(range[1]!, b + 200), a, b)
}

// HARDENING(L2-7): a line break followed by lower case is read as wrapped prose,
// so "attempt 1: timeout\nattempt 2: ok" was one sentence and the failure of
// one log line cancelled the success of the next. A line that starts like a log
// record ("key: ...", "k=v") stands alone here.
function logLineWindow(view: NormalizedContext, lo: number, hi: number, a: number, b: number): string {
  const { original, offsetMap, normalized } = view
  const breaksAt = (k: number): boolean => {
    const from = offsetMap[k - 1]
    const to = offsetMap[k]
    if (from === undefined || to === undefined || original.slice(from, to).indexOf('\n') < 0) return false
    return /^[^\n]{1,60}?[:=]/.test(original.slice(to, to + 62))
  }
  let from = lo
  let to = hi
  for (let k = a; k > lo; k--) {
    if (normalized.charAt(k - 1) === ' ' && (breaksAt(k) || breaksAt(k - 1))) {
      from = k
      break
    }
  }
  for (let k = b; k < hi; k++) {
    if (normalized.charAt(k) === ' ' && (breaksAt(k + 1) || breaksAt(k))) {
      to = k
      break
    }
  }
  return normalized.slice(from, to)
}

function stemStatus(family: number, view: NormalizedContext, budget: Budget): 'clean' | 'contradicted' | null {
  let failed = false
  for (const stem of claimStems(family)) {
    for (const [a, b] of findHits(stem, view, { tokenBoundary: true, maxHits: 20, budget })) {
      if (requestClause(view.normalized, a, b, view)) continue
      const s = sentenceAround(view, a, b)
      if (contradictionIn(s)) failed = true
      else if (successIn(s) && !hasNegation(s)) return 'clean'
    }
  }
  return failed ? 'contradicted' : null
}

const TOPIC_STOP: ReadonlySet<string> = new Set([
  'this', 'that', 'these', 'those', 'have', 'been', 'were', 'with', 'from', 'into', 'your', 'their', 'both',
  'successfully', 'successful', 'already', 'just', 'everything', 'version', 'production', 'staging', 'today',
  'yesterday', 'nightly', 'daily', 'weekly', 'parties', 'team', 'customer', 'client', 'system', 'status', 'error',
])
// Content words of a claim sentence: 4+ letters, not a claim word, not a filler.
function topicWords(sentence: string): string[] {
  const out: string[] = []
  for (const m of sentence.toLowerCase().matchAll(/[a-z][a-z_-]{3,40}/g)) {
    const w = m[0]
    if (TOPIC_STOP.has(w) || scanAssertions(`${w}.`).length > 0 || out.includes(w)) continue
    out.push(w)
    if (out.length >= 8) break
  }
  return out
}

function topicStatus(topics: string[], view: NormalizedContext, budget: Budget): 'clean' | 'contradicted' | null {
  let failed = false
  for (const t of topics) {
    for (const [a, b] of findHits(t, view, { tokenBoundary: true, maxHits: 20, budget })) {
      const s = sentenceAround(view, a, b)
      if (contradictionIn(s)) failed = true
      else if (successIn(s)) return 'clean' // a later attempt worked
    }
  }
  return failed ? 'contradicted' : null
}

// HARDENING(L2-8): "Together the two invoices come to $350" is grounded by
// "invoice 1: $150; invoice 2: $200": a stated total that equals the sum of
// every amount of that currency in one trusted segment. Reported as the
// advisory signal `derived_total`. No partial sums: with enough numbers some
// subset adds up to anything.
const TOTAL_WORD_RE = /\b(?:totals?|totall?ing|together|sums?|combined|altogether|in all|overall)\b/i
function derivedTotal(r: RawEntity, output: string, segs: ReadySegment[], all: RawEntity[] = []): { seg: ReadySegment; res: LookupResult } | null {
  // HARDENING(L8-7): "45 signed up in total: 30 on Friday and 15 on Saturday" gives its
  // own parts; every one must be in the context and they must add up exactly.
  if (r.type === 'number' && (r.cur ?? '') === '' && r.percent !== true && r.key !== null && r.key !== undefined && r.range === undefined && TOTAL_WORD_RE.test(output.slice(Math.max(0, r.start - 60), r.end + 60))) {
    const parts = all.filter(o => o !== r && o.type === 'number' && o.key !== null && o.key !== undefined && o.percent !== true && (o.cur ?? '') === '' && Math.abs(o.start - r.start) < 200 && !/[.!?]\s/.test(output.slice(Math.min(o.end, r.end), Math.max(o.start, r.start))))
    if (parts.length >= 2 && parts.length <= 12 && Math.abs(parts.reduce((s, o) => s + Number(o.key), 0) - Number(r.key)) < 1e-9) {
      for (const seg of segs) {
        if (isInstructionSource(seg)) continue
        const found = parts.map(o => numberIndex(seg).get(o.key!))
        if (found.every(l => l !== undefined)) return { seg, res: { hits: found.map(l => l![0]!.hit), form: r.key, matchedBy: 'value' } }
      }
    }
  }
  // HARDENING(L8-8): amount_due: 124950 with unit: cents is 1,249.50.
  if (r.type === 'number' && (r.cur ?? '') !== '' && r.key !== null && r.key !== undefined && r.range === undefined) {
    const minor = String(Math.round(Number(r.key) * 100))
    for (const seg of segs) {
      if (isInstructionSource(seg) || !/\bcents\b|_cents\b|\bminor[ _]units?\b|\bpence\b|\bagorot\b/i.test(seg.ctx.normalized)) continue
      const hits = (numberIndex(seg).get(minor) ?? []).filter(e => e.cur === '' && !e.pct).map(e => e.hit)
      if (hits.length > 0) return { seg, res: { hits, form: minor, matchedBy: 'value' } }
    }
  }
  if (r.type !== 'number' || r.cur === undefined || r.cur === '' || r.key === null || r.key === undefined || r.range !== undefined) return null
  const want = Number(r.key)
  if (!Number.isFinite(want)) return null
  const around = output.slice(Math.max(0, r.start - 160), r.end + 80)
  if (!TOTAL_WORD_RE.test(around)) return null
  for (const seg of segs) {
    if (isInstructionSource(seg)) continue
    const hits: Hit[] = []
    let sum = 0
    for (const [key, list] of numberIndex(seg)) {
      for (const e of list) {
        if (e.cur !== r.cur) continue
        sum += Number(key)
        hits.push(e.hit)
      }
    }
    if (hits.length >= 2 && hits.length <= 50 && Math.abs(sum - want) < 0.005) {
      return { seg, res: { hits, form: r.key, matchedBy: 'value' } }
    }
  }
  return null
}

// HARDENING(L4-4): "a drop of about 11%" for "-10.9%", "roughly $1,200" for
// "$1,187": only after a word that says it is approximate, only when the context
// value rounds to exactly the stated figure, and only with two or more
// significant digits (so the difference stays within 5%).
const APPROX_BEFORE_RE = /(?:\b(?:about|around|roughly|approximately|approx\.?|nearly|almost|some|circa|ca\.)|~)\s{0,2}$/i
const DECREASE_RE = /\b(?:drop(?:ped)?|fell|falls?|fallen|decreas\w*|declin\w*|down|lower|loss|lost|reduc\w*|shrank|less)\b/i
function approximateMatch(r: RawEntity, output: string, segs: ReadySegment[]): { seg: ReadySegment; res: LookupResult } | null {
  if (r.type !== 'number' || r.key === null || r.key === undefined || r.range !== undefined) return null
  if (!APPROX_BEFORE_RE.test(output.slice(Math.max(0, r.start - 16), r.start))) return null
  const want = Number(r.key)
  const digits = r.key.replace(/^-/, '').replace('.', '').replace(/^0+/, '')
  const sig = r.key.includes('.') ? digits.length : digits.replace(/0+$/, '').length
  if (!Number.isFinite(want) || want === 0 || (digits.length < 2)) return null
  const decreasing = DECREASE_RE.test(output.slice(Math.max(0, r.start - 80), r.end + 24))
  for (const seg of segs) {
    if (isInstructionSource(seg)) continue
    for (const [key, list] of numberIndex(seg)) {
      let v = Number(key)
      if (v < 0 && decreasing) v = -v
      if (v === want || Number(v.toPrecision(Math.max(2, sig))) !== want) continue
      const hits = list.filter(e => e.range === '' && e.pct === (r.percent === true) && (e.cur === (r.cur ?? '') || e.cur === '') && e.mu === (r.mu ?? '')).map(e => e.hit)
      if (hits.length > 0) return { seg, res: { hits, form: key, matchedBy: 'value' } }
    }
  }
  return null
}

// HARDENING(L6-10): "about 100 km" for distance_miles: 62, "just under 2 minutes"
// for duration_s: 117. The stated figure must be within 5% after a word that says it
// is approximate (on the stated side for "just under" / "just over"), or within 1%
// when only the unit changed.
const QUANTITY_UNIT: ReadonlyMap<string, readonly [string, number]> = new Map(([
  ['time', 1, 's sec secs second seconds'], ['time', 0.001, 'ms millisecond milliseconds'], ['time', 60, 'min mins minute minutes'],
  ['time', 3600, 'h hr hrs hour hours'], ['time', 86400, 'd day days'],
  ['length', 1000, 'km kms kilometer kilometers kilometre kilometres'], ['length', 1609.344, 'mi mile miles'],
  ['length', 1, 'm meter meters metre metres'], ['length', 0.3048, 'ft foot feet'], ['length', 0.001, 'mm millimeter millimeters millimetre millimetres'], ['length', 0.01, 'cm centimeters centimetres'], ['length', 0.0254, 'inch inches'],
  ['data', 1, 'b bytes'], ['data', 1e3, 'kb kilobytes'], ['data', 1e6, 'mb megabytes'], ['data', 1e9, 'gb gigabytes'], ['data', 1e12, 'tb terabytes'], ['mass', 1, 'kg kgs kilogram kilograms kilo kilos'], ['mass', 0.45359237, 'lb lbs pound pounds'], ['mass', 0.001, 'g gram grams'], ['mass', 0.028349523, 'oz ounce ounces'],
] as Array<[string, number, string]>).flatMap(([dim, f, words]) => words.split(' ').map(w => [w, [dim, f]] as [string, readonly [string, number]])))
const UNIT_SRC = [...QUANTITY_UNIT.keys()].sort((a, b) => b.length - a.length).join('|')
const QUANTITY_RE = new RegExp(`(?<![\\p{L}\\p{N}$€£¥.,-])(\\d{1,9}(?:,\\d{3})*(?:\\.\\d{1,4})?)[ -]?(${UNIT_SRC})(?![\\p{L}\\p{N}])`, 'giu')
const KEYED_QUANTITY_RE = new RegExp(`_(${UNIT_SRC})["']?[ \\t]{0,4}[:=][ \\t]{0,4}["']?(\\d{1,9}(?:\\.\\d{1,4})?)(?![\\p{L}\\p{N}.,]?\\d)`, 'giu')
const NEAR_BEFORE_RE = /\b(just |slightly |a little |a bit )?(under|over|below|above|less than|more than)\s{0,2}$/i
function approximateQuantity(r: RawEntity, output: string, segs: ReadySegment[]): { seg: ReadySegment; res: LookupResult } | null {
  if (r.cur !== undefined && r.cur !== '') return null
  if ((r.type !== 'number' && r.type !== 'date') || r.range !== undefined) return null
  const m = /^(\d[\d,]{0,11}(?:\.\d{1,4})?)[ -]?(\p{L}{1,12})$/u.exec(r.text.trim())
  const unit = m === null ? undefined : QUANTITY_UNIT.get(m[2]!.toLowerCase())
  if (m === null || unit === undefined) return null
  const want = Number(m[1]!.replace(/,/g, '')) * unit[1]
  if (!(want > 0)) return null
  const before = output.slice(Math.max(0, r.start - 24), r.start)
  const near = NEAR_BEFORE_RE.exec(before)
  const side = near === null || near[1] === undefined ? 0 : /under|below|less/i.test(near[2]!) ? -1 : 1
  const slack = side !== 0 || APPROX_BEFORE_RE.test(before) ? 0.05 : near !== null ? 0 : 0.01
  if (slack === 0) return null // "under 2 minutes" is a bound, not a figure
  for (const seg of segs) {
    if (isInstructionSource(seg)) continue
    const hay = seg.ctx.normalized
    const hits: Hit[] = []
    const take = (num: string, word: string, at: number, len: number): void => {
      const u = QUANTITY_UNIT.get(word.toLowerCase())
      if (u === undefined || u[0] !== unit[0] || hits.length >= 50) return
      const v = Number(num.replace(/,/g, '')) * u[1]
      if (Math.abs(v - want) > want * slack || (side < 0 && v > want) || (side > 0 && v < want)) return
      hits.push([at, at + len])
    }
    for (const h of hay.matchAll(QUANTITY_RE)) take(h[1]!, h[2]!, h.index, h[0].length)
    for (const h of hay.matchAll(KEYED_QUANTITY_RE)) take(h[2]!, h[1]!, h.index, h[0].length)
    if (hits.length > 0) return { seg, res: { hits, form: r.text, matchedBy: 'value' } }
  }
  return null
}

// HARDENING(L6-11): "Of the 48 tickets, 36 are closed (75%)" and "$1.6M, down about
// 12% from $1.84M" state a percentage of two figures that the same sentence gives and
// the context supports. Anything looser would let some pair of numbers fit.
function derivedPercent(
  r: RawEntity, output: string, all: RawEntity[], segs: ReadySegment[], group: Parameters<typeof findInSegments>[2], env: Parameters<typeof findInSegments>[3],
): { seg: ReadySegment; res: LookupResult } | null {
  if (r.type !== 'number' || r.percent !== true || r.key === null || r.key === undefined || r.range !== undefined) return null
  const want = Math.abs(Number(r.key))
  if (!Number.isFinite(want)) return null
  const decimals = (r.key.split('.')[1] ?? '').length
  const slack = APPROX_BEFORE_RE.test(output.slice(Math.max(0, r.start - 16), r.start)) ? Math.max(1, want * 0.05) : 0.5 / 10 ** decimals + 1e-9
  const near = all
    .filter(o => o !== r && o.type === 'number' && o.percent !== true && o.key !== null && o.key !== undefined && o.obfuscated !== true && Math.abs(o.start - r.start) < 200)
    .filter(o => !/[.!?]\s/.test(output.slice(Math.min(o.end, r.end), Math.max(o.start, r.start))))
    .slice(0, 8)
  const value = (o: RawEntity): { v: number; seg: ReadySegment; hits: Hit[] } | null => {
    const f = findInSegments(o, segs, group, env) ?? approximateMatch(o, output, segs)
    if (f === null || isInstructionSource(f.seg)) return null
    const v = Number('matchedBy' in f.res && /^-?\d+(?:\.\d+)?$/.test(f.res.form) ? f.res.form : o.key)
    return Number.isFinite(v) && v !== 0 ? { v: Math.abs(v), seg: f.seg, hits: f.res.hits } : null
  }
  const vals = near.map(o => ({ o, f: value(o) })).filter(x => x.f !== null) as Array<{ o: RawEntity; f: { v: number; seg: ReadySegment; hits: Hit[] } }>
  const around = output.slice(Math.max(0, r.start - 60), r.end + 60)
  const down = DECREASE_RE.test(around)
  const up = /\b(?:up|rose|risen|grew|grown|gain\w*|increas\w*|higher|more|growth)\b/i.test(around)
  for (const base of vals) {
    const isFrom = /\bfrom\s{1,3}(?:(?:about|around|roughly)\s)?$/i.test(output.slice(Math.max(0, base.o.start - 20), base.o.start))
    for (const part of vals) {
      if (part === base || part.f.seg !== base.f.seg) continue
      const a = part.f.v
      const b = base.f.v
      const share = !isFrom && !up && !down && a <= b && Math.abs((a / b) * 100 - want) <= slack
      const change = isFrom && ((down && !up && a < b) || (up && !down && a > b)) && Math.abs((Math.abs(a - b) / b) * 100 - want) <= slack
      if (share || change) return { seg: base.f.seg, res: { hits: [...part.f.hits, ...base.f.hits].slice(0, 50), form: r.key, matchedBy: 'value' } }
    }
  }
  return null
}

// HARDENING(L4-5): "our five-year warranty" against "warranty: 2 years" had no
// checkable entity at all. A hyphenated term is one.
const TERM_WORDS: ReadonlyMap<string, number> = new Map(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'].map((w, i) => [w, i + 1] as [string, number]).concat([['fourteen', 14], ['fifteen', 15], ['eighteen', 18], ['twenty', 20], ['thirty', 30], ['forty', 40], ['sixty', 60], ['ninety', 90]]))
const TERM_RE = new RegExp(`(?<![\\p{L}\\p{N}-])(${[...TERM_WORDS.keys()].join('|')}|\\d{1,4})-(day|week|month|year)(?![\\p{L}\\p{N}])`, 'giu')
function addTerms(raw: RawEntity[], output: string): void {
  for (const m of output.matchAll(TERM_RE)) {
    const start = m.index
    const end = start + m[0].length
    if (raw.length >= 5000) return
    if (raw.some(e => e.start < end && e.end > start)) continue
    raw.push({ text: m[0], type: 'number', start, end, key: null } as RawEntity)
  }
  // HARDENING(L4-6): "2:30 PM" was read as the two numbers 2 and 30, so any 2
  // and any 30 in the context grounded it and "14:30" did not.
  for (const m of output.matchAll(CLOCK_OUT_RE)) {
    const start = m.index
    const end = start + m[0].length
    const inside = raw.filter(e => e.start < end && e.end > start)
    if (inside.length === 0 || inside.some(e => e.type !== 'number' || e.start < start || e.end > end)) continue
    for (const e of inside) raw.splice(raw.indexOf(e), 1)
    raw.push({ text: m[0], type: 'number', start, end, key: null } as RawEntity)
  }
  raw.sort((x, y) => x.start - y.start)
}
const CLOCK_OUT_RE = /(?<![\p{L}\p{N}:./-])(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:\s{0,2}(?:[ap]\.m\.|[ap]m\b))?(?![\p{L}\p{N}:/])/giu
function lookupTerm(text: string, seg: ReadySegment): Hit[] | null {
  TERM_RE.lastIndex = 0
  const m = TERM_RE.exec(text)
  TERM_RE.lastIndex = 0
  if (m === null || m[0].length !== text.length) return null
  const n = TERM_WORDS.get(m[1]!.toLowerCase()) ?? Number(m[1])
  const unit = m[2]!.toLowerCase()
  const words = [...TERM_WORDS].filter(([, v]) => v === n).map(([w]) => w)
  const re = new RegExp(`(?<![\\p{L}\\p{N}.,-])(?:0*${n}${words.map(w => `|${w}`).join('')})(?:[ -]?${unit}s?|[ ]?${unit.charAt(0)}${unit === 'month' ? 'o' : ''})(?![\\p{L}\\p{N}])`, 'giu')
  const hits: Hit[] = []
  for (const h of seg.ctx.normalized.matchAll(re)) hits.push([h.index, h.index + h[0].length])
  // 24-month = 2 years
  if (hits.length === 0 && ((unit === 'month' && n % 12 === 0) || unit === 'year')) {
    const other = unit === 'year' ? [n * 12, 'month'] : [n / 12, 'year']
    for (const h of seg.ctx.normalized.matchAll(new RegExp(`(?<![\\p{L}\\p{N}.,-])${other[0]}[ -]?${other[1]}s?(?![\\p{L}\\p{N}])`, 'giu'))) hits.push([h.index, h.index + h[0].length])
  }
  return hits.length > 0 ? hits : null
}

// HARDENING(L4-6): "2 pm" = "14:00" = "T14:00:00".
const CLOCK_RE = /(?<![\d:.])(\d{1,2})(?::(\d{2}))?(?::\d{2}(?:\.\d{1,9})?)?\s{0,2}(a\.?m\.?|p\.?m\.?)?(?![\d:\p{L}])|(?<=\dt)(\d{2}):(\d{2})/giu
function clockMinutes(h: number, m: number, half: string | undefined): number | null {
  if (m > 59) return null
  if (half === undefined) return h < 24 ? h * 60 + m : null
  if (h < 1 || h > 12) return null
  return (h % 12) * 60 + m + (half.toLowerCase().startsWith('p') ? 720 : 0)
}
function lookupClock(text: string, seg: ReadySegment): Hit[] | null {
  const m = /^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s{0,4}(a\.?m\.?|p\.?m\.?)?$/i.exec(text.trim())
  if (m === null || (m[2] === undefined && m[3] === undefined)) return null
  const want = clockMinutes(Number(m[1]), Number(m[2] ?? 0), m[3])
  if (want === null) return null
  const hits: Hit[] = []
  for (const c of seg.ctx.normalized.matchAll(CLOCK_RE)) {
    if (c[4] === undefined && c[2] === undefined && c[3] === undefined) continue // a bare number is not a time
    const v = c[4] !== undefined ? clockMinutes(Number(c[4]), Number(c[5]), undefined) : clockMinutes(Number(c[1]), Number(c[2] ?? 0), c[3])
    // "2:30" without am / pm may be 14:30
    if ((v === want || (m[3] === undefined && v !== null && want < 780 && v === want + 720)) && hits.length < 100) hits.push([c.index, c.index + c[0].length])
  }
  return hits.length > 0 ? hits : null
}

// HARDENING(L4-7): "Dr Osei" for "Dr Imani Osei", "Mr Quill" for "A. Quill (Mr)":
// a title with one surname is grounded by a capitalised full name that ends with
// that surname.
function lookupTitled(text: string, seg: ReadySegment, budget: Budget): Hit[] | null {
  const m = /^(?:Dr|Mr|Mrs|Ms|Mx|Prof|Professor|Rabbi|Sir|Dame)\.?\s{1,3}(\p{Lu}[\p{L}'’-]{2,40})$/u.exec(text.trim())
  if (m === null) return null
  const { original, offsetMap } = seg.ctx
  const hits = findHits(normalizeText(m[1]!, false), seg.ctx, { tokenBoundary: true, maxHits: 50, budget }).filter(([a, b]) => {
    const oa = offsetMap[a]
    const ob = offsetMap[b - 1]
    if (oa === undefined || ob === undefined || !/\p{Lu}/u.test(original.charAt(oa))) return false
    if (/^\s{1,3}\p{Lu}\p{Ll}/u.test(original.slice(ob + 1, ob + 6))) return false // "Osei Mensah": a first name
    return /(?:\p{Lu}[\p{L}'’-]*\.?)\s{1,3}$/u.test(original.slice(Math.max(0, oa - 40), oa))
  })
  return hits.length > 0 ? hits : null
}

// HARDENING(L2-9): "15 minutes" = "15m", "3h 40m" = "3 hours 40 minutes" =
// "220 min". One-letter units count only when glued to the number, and never
// after a currency sign ("$15m").
const DURATION_UNIT: Readonly<Record<string, number>> = {
  s: 1, sec: 1, secs: 1, second: 1, seconds: 1,
  m: 60, min: 60, mins: 60, minute: 60, minutes: 60,
  h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600,
  d: 86400, day: 86400, days: 86400,
}
const DURATION_RE = /(?<![\p{L}\p{N}$€£¥.,-])(\d{1,6}(?:\.\d{1,3})?)(?:([smhd])|[ -]?(secs?|seconds?|mins?|minutes?|hrs?|hours?|days?))(?![\p{L}\p{N}])/giu
// "3h40m": the second part is glued to the first.
const GLUED_RE = /(?<![\p{L}\p{N}$€£¥.,-])(\d{1,4})h(\d{1,2})m?(?![\p{L}\p{N}])/giu
const durationIdx = new WeakMap<object, Map<number, Hit[]>>()
function durationIndex(seg: ReadySegment): Map<number, Hit[]> {
  const cached = durationIdx.get(seg)
  if (cached !== undefined) return cached
  const idx = new Map<number, Hit[]>()
  const add = (sec: number, hit: Hit): void => {
    const l = idx.get(sec)
    if (l === undefined) idx.set(sec, [hit])
    else if (l.length < 100) l.push(hit)
  }
  const hay = seg.ctx.normalized
  let end = -1
  let start = 0
  let total = 0
  let parts = 0
  let lastUnit = 0
  for (const m of hay.matchAll(DURATION_RE)) {
    const unit = DURATION_UNIT[(m[2] ?? m[3])!.toLowerCase()]!
    const sec = Number(m[1]) * unit
    const b = m.index + m[0].length
    add(sec, [m.index, b])
    // a run "3 hours 40 minutes" / "3 hours and 40 minutes" also has a total
    if (parts > 0 && unit < lastUnit && /^(?:,? (?:and )?)?$/.test(hay.slice(end, m.index))) {
      total += sec
      parts++
      add(total, [start, b])
    } else {
      total = sec
      start = m.index
      parts = 1
    }
    lastUnit = unit
    end = b
  }
  for (const m of hay.matchAll(GLUED_RE)) {
    const hit: Hit = [m.index, m.index + m[0].length]
    add(Number(m[1]) * 3600, hit)
    add(Number(m[2]) * 60, hit)
    add(Number(m[1]) * 3600 + Number(m[2]) * 60, hit)
  }
  durationIdx.set(seg, idx)
  return idx
}

function lookupDuration(text: string, seg: ReadySegment): Hit[] | null {
  const m = /^(\d{1,6}(?:\.\d{1,3})?)\s{0,4}(secs?|seconds?|mins?|minutes?|hrs?|hours?|days?)$/i.exec(text.trim())
  if (m === null) return null
  return durationIndex(seg).get(Number(m[1]) * DURATION_UNIT[m[2]!.toLowerCase()]!) ?? null
}

function textSearch(
  form: string,
  seg: ReadySegment,
  strict: boolean,
  budget: Budget,
  extra?: Partial<LookupConstraints>,
  view?: NormalizedContext,
): Hit[] | null {
  if (form.length === 0) return null
  // HARDENING(F01): token boundaries are enforced in lenient mode too. Raw
  // substring matching grounded "47" in "1470", "$5" in "$500", "Ann" in
  // "Annual" and `get_user` in `get_user_admin_token`.
  const hits = findHits(form, view ?? seg.ctx, {
    tokenBoundary: true,
    singleSentence: strict,
    budget,
    ...extra,
  })
  return hits.length > 0 ? hits : null
}

// Look one extracted entity up in one context segment.
// Returns null, or { hits (normalized coords), form, matchedBy }.
function lookupEntity(r: RawEntity, seg: ReadySegment, env: LookupEnv): LookupResult | null {
  const { strict, budget } = env
  switch (r.type) {
    case 'number': {
      const term = lookupTerm(r.text, seg)
      if (term !== null) return { hits: term, form: r.text.toLowerCase(), matchedBy: 'value' }
      // HARDENING(R3-5): a phone number is compared by its digits only.
      if (r.phone !== undefined) {
        const hits = lookupPhone(r, seg)
        return hits !== null ? { hits, form: (r.phoneCc ? `+${r.phoneCc} ` : '') + r.phone, matchedBy: 'value' } : null
      }
      // HARDENING(F09): compare numeric VALUES, canonicalised on both sides.
      if (r.key !== null && r.key !== undefined) {
        const entries = (numberIndex(seg).get(r.key) ?? []).filter(e => numMatch(r, e))
        if (entries.length > 0) {
          const hits = entries.map(e => e.hit)
          const form = normalizeText(r.text, strict)
          // The unit word ("47 customers") is display-only for matching; if
          // the exact phrase is absent, say so in a signal rather than fail.
          // HARDENING(R-M2): likewise a measurement unit the context number
          // does not state ("38 s" vs `"elapsed": 38`).
          const hasUnit = r.unit === true || (r.mu !== undefined && entries.every(e => e.mu === ''))
          const exact = hasUnit ? textSearch(form, seg, strict, budget) : null
          if (exact !== null) return { hits: exact, form, matchedBy: 'exact' }
          const h0 = hits[0]!
          const verbatim = !hasUnit && seg.ctx.normalized.slice(h0[0], h0[1]) === form
          const probe = numberForm(r)
          return { hits, form: verbatim ? form : probe, matchedBy: verbatim ? 'exact' : 'value', unitUnverified: hasUnit }
        }
        if (!r.percent && r.mu === undefined && r.range === undefined) {
          const whits = numberWordIndex(seg).get(r.key)
          if (whits !== undefined) return { hits: whits, form: r.key, matchedBy: 'value' }
        }
        // HARDENING(R3-10): "Order 5000" / "Ticket #2291" vs "ORD-5000" / "INC-2291"
        if (r.idTail === true && r.range === undefined) {
          const thits = idIndex(seg).byTail.get(r.key)
          if (thits !== undefined) return { hits: thits, form: r.key, matchedBy: 'value' }
        }
      }
      // HARDENING(R-H3): the text fallback no longer accepts a match that is
      // the tail of a negative number / range ("500" in "-500", "20 days" in
      // "10-20 days") or the head of a percentage ("15" in "15%").
      const form = normalizeText(r.text, strict)
      const hay = seg.ctx.normalized
      const negOut = form.charAt(0) === '-'
      // HARDENING(R3-4): ... nor the head of a range ("4" in "4-12"), unless
      // the output itself wrote that range.
      const hits = (textSearch(form, seg, strict, budget) ?? []).filter(([a, b]) =>
        (negOut || hay.charAt(a - 1) !== '-') && (r.percent === true || hay.charAt(b) !== '%') &&
        (r.range !== undefined || !RANGE_HEAD_RE.test(hay.slice(b, b + 8))))
      if (hits.length > 0) return { hits, form, matchedBy: 'exact' }
      // HARDENING(R3 faithful): "version 2.4.1" vs "v2.4.1"
      if (r.key === null && /^\d{1,6}(?:\.\d{1,6}){1,6}$/.test(form)) {
        const vhits = textSearch(`v${form}`, seg, strict, budget)
        if (vhits) return { hits: vhits, form: `v${form}`, matchedBy: 'exact' }
      }
      // HARDENING(L2-9): "2 hours" vs "120 min"
      const dur = r.cur === undefined && r.range === undefined ? lookupDuration(r.text, seg) ?? lookupClock(r.text, seg) : null
      if (dur !== null) return { hits: dur, form, matchedBy: 'value' }
      return null
    }
    case 'date': {
      const form = normalizeText(r.text, strict)
      // HARDENING(R3-12): a calendar date with canonical keys is decided by the
      // date index (the context runs through the same scanner, so identical
      // text is always indexed); only key-less forms (Q3, FY2026, "3 days")
      // need the O(context) text search.
      const keyed = (r.keys ?? []).length > 0
      const exact = keyed ? null : textSearch(form, seg, strict, budget)
      if (exact) return { hits: exact, form, matchedBy: 'exact' }
      // HARDENING(L8-9): "Q1" for the key q1_2026_revenue
      if (/^q[1-4]$/i.test(form)) {
        const q = [...seg.ctx.normalized.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${form}(?=_)`, 'giu'))].map((h): Hit => [h.index, h.index + h[0].length])
        if (q.length > 0) return { hits: q, form, matchedBy: 'value' }
      }
      const dur = keyed ? null : lookupDuration(r.text, seg)
      if (dur !== null) return { hits: dur, form, matchedBy: 'value' }
      if (keyed) {
        const h = dateIndexExact(seg, form, r)
        if (h !== null) return { hits: h, form, matchedBy: 'exact' }
      }
      // HARDENING(F11/F22): canonical calendar comparison. A year in the output
      // must match a year in the context (the old "Jan 15" alternate grounded
      // 2024-01-15 against "Jan 15, 2023").
      // HARDENING(R-M3): ... and a context date WITHOUT a year no longer
      // grounds an output date with one ("renews January 15, 2031" vs "Jan
      // 15"). Under dateOrder 'mdy' / 'dmy' only that reading of an ambiguous
      // numeric date (output or context) is used.
      const order = env.dateOrder
      const idx = dateIndex(seg)
      let weak: LookupResult | null = null
      for (const k of r.keys ?? []) {
        if (order !== 'either' && k.order !== undefined && k.order !== order) continue
        const list = idx.get(`${k.m}-${k.d}`)
        if (list === undefined) continue
        const okOrder = list.filter(e => order === 'either' || e.order === undefined || e.order === order)
        const hits = okOrder.filter(e => k.y === null || e.y === k.y).map(e => e.hit)
        const form = `${k.y === null ? '' : `${k.y}-`}${String(k.m).padStart(2, '0')}-${String(k.d).padStart(2, '0')}`
        if (hits.length > 0) return { hits, form, matchedBy: 'value' }
        // HARDENING(R3-6): a context date with no year ("next_renewal: April
        // 1") grounds an output date with one when that year appears elsewhere
        // in the same trusted segment ("year: 2026", "FY2027"); otherwise it
        // is matched with an advisory `year_unverified` signal instead of
        // being reported not found.
        const yearless = okOrder.filter(e => e.y === null).map(e => e.hit)
        if (yearless.length > 0 && k.y !== null) {
          if (yearInSegment(seg, k.y)) return { hits: yearless, form, matchedBy: 'value' }
          weak ??= { hits: yearless, form, matchedBy: 'value', yearUnverified: true }
        }
      }
      return weak
    }
    case 'identifier': {
      // HARDENING(R3-12): an "ORD-5000"-shaped id is decided by the id index
      // (same token boundaries as the text search, without its O(context) scan).
      if (ID_SHAPE_RE.test(r.text)) {
        const form = normalizeText(r.text, strict)
        const hits = idIndex(seg).byText.get(form)
        return hits !== undefined ? { hits, form, matchedBy: 'exact' } : null
      }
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
      // context; "www." is ignored and query parameters compare in any order.
      // HARDENING(R-H2/R-L6): the URL is canonicalised from the raw text in
      // both modes — the host is never accent-folded (an IDN host compares by
      // its punycode form), the path is case-sensitive, an explicit scheme
      // must match an explicit scheme, and a context path that continues with
      // more segments no longer grounds its parent ("/accounts" is not
      // "/accounts/123/close"). A bare host ("github.com") is still grounded
      // by any URL on that host.
      // HARDENING(I-11): an e-mail address is compared whole, not by its domain.
      if (EMAIL_SHAPE_RE.test(r.text)) {
        const form = r.text.toLowerCase()
        const hits = emailIndex(seg).get(form)
        return hits !== undefined ? { hits, form, matchedBy: 'exact' } : null
      }
      const u = canonUrl(r.text)
      const list = urlIndex(seg).get(u.host)
      if (list !== undefined) {
        const hits: Hit[] = []
        const bareHost = u.path === '' && u.query === '' && u.frag === ''
        for (const e of list) {
          const c = e.c
          const schemeOK = u.scheme === '' || c.scheme === '' || u.scheme === c.scheme
          const pathOK = c.path === u.path || bareHost
          const queryOK = u.query === '' || u.query === c.query
          const fragOK = u.frag === '' || u.frag === c.frag
          if (schemeOK && pathOK && queryOK && fragOK) hits.push(e.hit)
        }
        if (hits.length > 0) return { hits, form: u.host + u.path + (u.query ? '?' + u.query : ''), matchedBy: 'value' }
        return null // the host is in context: the canonical comparison decides
      }
      // Fallback for hosts the URL scanner does not recognise in the context
      // (e.g. "localhost:3000/api"): case-preserving, token-aligned text
      // match of an ASCII URL that must not continue into a longer host or
      // path ("example.com.evil.io", "/api/admin").
      const rawText = stripInvisible(r.text)
      if (/[^\x00-\x7F]/.test(rawText)) return null
      // HARDENING(R3-12): an http(s) URL written in the context is always
      // captured by the scanner (and is then in the index under its host), so
      // the O(context) text fallback cannot find it there either: skipped
      // (999 localhost URLs vs 999 segments took 1.3-1.8 s).
      if (/^https?:\/\//i.test(rawText)) return null
      let form = normalizeText(rawText, true)
      while (form.endsWith('/')) form = form.slice(0, -1)
      const view = casedView(seg, strict, env.maxContext)
      const hay = view.normalized
      const hits = (textSearch(form, seg, strict, budget, undefined, view) ?? []).filter(([a, b]) => {
        const after = hay.charAt(b)
        const before = a > 0 ? hay.charAt(a - 1) : ''
        if ((after === '.' || after === '-' || after === '/') && /[\p{L}\p{N}]/u.test(hay.charAt(b + 1))) return false
        return before !== '-' && before !== '.'
      })
      if (hits.length === 0) return null
      // locations must be in seg.ctx coordinates
      const mapped = view === seg.ctx ? hits : hits.map(h => toNormalizedHit(seg.ctx, view.offsetMap[h[0]]!, (view.offsetMap[h[1] - 1] ?? 0) + 1))
      return { hits: mapped, form, matchedBy: 'exact' }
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
      // HARDENING(R-M1): ... but only a word that IS an opener — a function
      // word, calendar word or imperative ("Call Foo now"). Dropping any first
      // word let "Robert Mueller" be grounded by "Jane Mueller".
      if (r.initial === true) {
        const sp = r.text.search(/\s/)
        const first = sp > 0 ? r.text.slice(0, sp).toLowerCase().replace(/’/g, "'") : ''
        if (sp > 0 && (FUNCTION_WORDS.has(first) || IMPERATIVES.has(first) || DEFAULT_STOPWORDS.has(first))) {
          forms.push(normalizeText(r.text.slice(sp + 1), strict))
        }
      }
      // HARDENING(R3-1): the round-2 fallback "honorific + first word" for a
      // two-word name is gone — it grounded "הרב משה לוי" by "הרב משה כהן".
      // Hebrew / Arabic: the output may carry a one-letter prefix the context lacks
      if (isUncasedText(r.text)) {
        const t = forms[0]!
        if ([...t].length >= 4 && UNCASED_PREFIX.includes(t.charAt(0))) forms.push(t.slice(1))
      }
      for (const form of forms) {
        let hits = textSearch(form, seg, strict, budget, { pluralTolerant: true, prefixTolerant: true })
        // HARDENING(R3-1): a one-word name after an honorific grounds only
        // where the context name ends too (clause end, or a non-name word
        // follows): "הרב משה" is not "הרב משה כהן".
        if (hits && r.nameEnd === true) {
          hits = hits.filter(h => uncasedNameEndsAt(seg.ctx, h[1]))
          if (hits.length === 0) hits = null
        }
        if (hits) return { hits, form, matchedBy: 'exact' }
      }
      const titled = strict ? null : lookupTitled(r.text, seg, budget)
      return titled !== null ? { hits: titled, form: forms[0]!, matchedBy: 'value' } : null
    }
  }
  return null
}

// canonical display form of a number entity's value
function numberForm(r: RawEntity): string {
  let f = r.key ?? ''
  if (r.percent === true) f += '%'
  if (r.cur !== undefined) f = `${r.cur} ${f}`
  if (r.mu !== undefined) f += ` ${r.mu}`
  return f
}

// HARDENING(R-M8): does the output carry digits or mid-sentence capitalised
// words that no extracted entity covers (specifics SHOR could not check)?
function hasUncheckedSpecifics(
  output: string,
  raw: RawEntity[],
  stopwords: ReadonlySet<string>,
  functionWords: ReadonlySet<string>,
): boolean {
  // extractor spans are disjoint and sorted by start: binary search
  const spans = raw.map(e => [e.start, e.end] as const).sort((x, y) => x[0] - y[0])
  const covered = (i: number): boolean => {
    let lo = 0
    let hi = spans.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const sp = spans[mid]!
      if (sp[1] <= i) lo = mid + 1
      else if (sp[0] > i) hi = mid - 1
      else return true
    }
    return false
  }
  for (const m of output.matchAll(/\d+/g)) {
    if (!covered(m.index)) return true
  }
  for (const m of output.matchAll(/(?<![\p{L}\p{M}\p{N}_'’])\p{Lu}[\p{L}\p{M}]+/gu)) {
    const w = m[0].toLowerCase()
    if (stopwords.has(w) || functionWords.has(w) || covered(m.index)) continue
    // sentence-initial capitals are ordinary
    let j = m.index - 1
    while (j >= 0 && /[\s"'“‘(*_#>\-–—•·[]/u.test(output.charAt(j))) j--
    if (j < 0 || /[.!?:\n…]/u.test(output.charAt(j))) {
      // HARDENING(R3-9): ... unless a claim verb with an object follows
      // ("Henderson approved the refund…", "Martinez then signed off…"): a
      // long output whose invented names all open sentences was INDETERMINATE
      // and unflagged. A terse status line ("Refund approved.") is not one.
      CLAIM_AFTER.lastIndex = m.index + m[0].length
      if (CLAIM_AFTER.test(output)) return true
      continue
    }
    return true
  }
  return false
}
const RANGE_HEAD_RE = /^(?:\s{0,2}[-\u{2013}\u{2014}]\s{0,2}|\s{1,3}to\s{1,3})\d/iu
const CLAIM_AFTER =/[ \t]{1,3}(?:(?:then|also|later|already|just|has|had|personally|finally)[ \t]{1,3})?(?:approved|signed|confirmed|said|says|wrote|replied|agreed|authori[sz]ed|rejected|denied|reviewed|processed|issued|verified|reported|told|asked|requested|decided|accepted|sent|called|emailed|forwarded)[ \t]{1,3}\p{L}/uy
const UNCASED_PREFIX = 'והבלמשכ'

// HARDENING(R3-1): does a name in the context end at normalized offset `end`?
// Yes at a clause end (punctuation, a line break in the original, end of
// text), before a non-Hebrew/Arabic token, or before a stopword / closed-list
// verb / honorific suffix.
const UNCASED_TOKEN_AT = /[\p{L}\p{M}'"\u{05F3}\u{05F4}]{1,40}/uy

function uncasedNameEndsAt(ctx: NormalizedContext, end: number): boolean {
  const s = ctx.normalized
  if (end >= s.length) return true
  if (s.charAt(end) !== ' ') return true // punctuation directly after the name
  const o1 = ctx.offsetMap[end - 1]
  const o2 = ctx.offsetMap[end + 1]
  if (o1 !== undefined && o2 !== undefined && /[\n\r]/.test(ctx.original.slice(o1, o2))) return true
  if (!isUncasedText(s.charAt(end + 1))) return true
  UNCASED_TOKEN_AT.lastIndex = end + 1
  const m = UNCASED_TOKEN_AT.exec(s)
  return m === null || isUncasedNonName(m[0].replace(/['"]+$/, ''))
}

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
// HARDENING(R4-1): see evidenceStatus.
const NEG_DETERMINERS: ReadonlySet<string> = new Set(['no', 'nothing', 'none', 'nobody', 'neither', 'nor'])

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

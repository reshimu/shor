// Public types for @reshimu/shor.

export type EntityType =
  | 'proper_noun'
  | 'identifier'
  | 'number'
  | 'date'
  | 'quoted_string'
  | 'citation'
  | 'url'

export type Level = 'GROUNDED' | 'PARTIAL' | 'UNGROUNDED' | 'INDETERMINATE'

/** HARDENING(F18): which context segment an entity was matched in. */
export interface SourceRef {
  /** Index into `contextSegments`; -1 for the plain `context` string. */
  index: number
  /** The segment's `source` label; present but `undefined` when the segment had none. */
  source?: string | undefined
  /** false = the entity occurs only in an untrusted segment (then `found` is false). */
  trusted: boolean
}

export interface Entity {
  text: string
  normalized: string
  type: EntityType
  found: boolean
  locations: Array<[number, number]>
  /**
   * HARDENING(F09/F11/F12): present (as 'value') when the entity was matched by
   * canonical value — numeric value, calendar date or canonical URL — rather
   * than by its literal text. Absent for literal matches.
   */
  matchedBy?: 'value'
  /** Only when `contextSegments` was supplied. `locations` are relative to that segment's text. */
  sourceRef?: SourceRef
}

export interface ClassifyOptions {
  strict?: boolean
  minEntities?: number
  entityTypes?: EntityType[] | ['all']
  stopwords?: string[]
  /** Additive: extends the stopword list in effect (built-in or `stopwords`). */
  extraStopwords?: string[]
  /**
   * How INDETERMINATE sets `flagForReview`.
   * 'auto' (default): flagged when the output is non-trivial — it makes a
   *   completion claim with no evidence, carries unfound entities below
   *   `minEntities`, is at least `indeterminateFlagLength` characters long, or is
   *   in a script SHOR cannot check.
   * 'never': the 0.1.1 behaviour (never flagged). 'always': always flagged.
   */
  flagIndeterminate?: 'auto' | 'never' | 'always'
  /** Default 280. */
  indeterminateFlagLength?: number
  /** Max `output` length (UTF-16 units). Longer → INDETERMINATE + flagForReview. Default 200000. */
  maxInputLength?: number
  /** Max total context length. Longer → INDETERMINATE + flagForReview. Default 2000000. */
  maxContextLength?: number
  /** Max distinct entities. More → INDETERMINATE + flagForReview. Default 1000. */
  maxEntities?: number
  /**
   * When true, the advisory signals `polarity_mismatch`, `unsupported_assertion`
   * and `unit_unverified` also set `flagForReview`. Default false.
   */
  strictSignals?: boolean
  /**
   * HARDENING(R-F05): whether an unsupported completion claim ("Done.",
   * "Email sent.") sets `flagForReview`. 'advisory' (default): reported in
   * `assertionSignals` / `hallucinationSignals` only. 'flag': flags an
   * otherwise INDETERMINATE result. `strictSignals: true` flags it regardless.
   */
  claimFlag?: 'flag' | 'advisory'
  /**
   * HARDENING(R-M3): reading of an ambiguous numeric date (4/3/2026).
   * 'either' (default): either reading may match. 'mdy' / 'dmy': only that one.
   */
  dateOrder?: DateOrder
  /** HARDENING(R-M5): max `contextSegments` entries. More → INDETERMINATE + flagForReview. Default 1000. */
  maxSegments?: number
}

/** HARDENING(F18): a piece of context with provenance. */
export interface ContextSegment {
  text: string
  /** Default true. Untrusted segments (e.g. the agent's own earlier output) never ground an entity. */
  trusted?: boolean
  source?: string
}

export interface ClassifyInput {
  output: string
  context: string
  /**
   * Optional provenance-aware context. When given, `context` may be '' (a
   * non-empty `context` is treated as one more trusted segment, index -1).
   */
  contextSegments?: Array<string | ContextSegment>
  options?: ClassifyOptions
}

export interface HallucinationSignal {
  kind:
    | 'ungrounded_entity'
    | 'untrusted_source_only'
    | 'unsupported_assertion'
    | 'polarity_mismatch'
    | 'unit_unverified'
    | 'derived_total'
    | 'approximate_match'
    /** HARDENING(L6-11): a percentage worked out from two supported figures in the same sentence (advisory). */
    | 'derived_percent'
    | 'unverifiable_script'
    | 'low_lexical_overlap'
    | 'invalid_input'
    | 'input_too_large'
    | 'entity_cap_exceeded'
    | 'config_error'
    /** HARDENING(R-H1): a mark / format character hidden inside a number or name. */
    | 'obfuscated_entity'
    /** HARDENING(R3-6): an output date's year is not stated in the matching context date or its segment. */
    | 'year_unverified'
    /** HARDENING(I-04): a completion claim whose evidence in trusted context is negated or contradicted; always flags. */
    | 'contradicted_claim'
    /**
     * HARDENING(R4-4): an identifier-shaped entity (dotted / camelCase /
     * snake_case / call / backticked code) not in context: code the agent is
     * writing. Advisory; the entity stays `found: false` but does not count.
     */
    | 'identifier_unverified'
  text: string
}

export interface ClassifyResult {
  level: Level
  score: number
  entities: Entity[]
  explanation: string
  flagForReview: boolean
  /** Always true: no model is consulted. */
  noLlmUsed: true
  /** Machine-readable reasons; advisory kinds do not change `level`. */
  hallucinationSignals: HallucinationSignal[]
  /** Completion-claim words in the output ("done", "sent", "deployed") with no matching evidence in trusted context. */
  assertionSignals: string[]
  /**
   * Of the adjacent pairs of found entities sharing an output sentence, the
   * fraction that also share a context sentence. null when there is no pair.
   */
  cooccurrenceScore: number | null
}

// Internal: a normalized view of the context with offsets back to the original.
export interface NormalizedContext {
  original: string
  normalized: string
  // offsetMap[i] is the original-string index that normalized[i] came from.
  offsetMap: number[]
  // Sentence boundaries in normalized-string coordinates, half-open [start, end).
  sentenceRanges: Array<[number, number]>
}

// Internal: a canonical calendar key ({y: null} when the text has no year).
export interface DateKey {
  y: number | null
  m: number
  d: number
  /** HARDENING(R-M3): set on the two readings of an ambiguous numeric date. */
  order?: 'mdy' | 'dmy'
}

// Internal: an extracted entity in raw form (before normalization for lookup).
export interface RawEntity {
  text: string
  type: EntityType
  start: number
  end: number
  // HARDENING: optional scanner annotations carried through to the lookup.
  /** number: canonical decimal value; null for versions / IPs. */
  key?: string | null
  /** number: written as a percentage. */
  percent?: boolean
  /** number: a unit word was captured into the span (display only). */
  unit?: boolean
  /** number: spelled out in words. */
  words?: true
  /** date: canonical calendar keys (both readings for an ambiguous d/m). */
  keys?: DateKey[]
  /** proper_noun: sentence-initial span whose first word may be an opener. */
  initial?: boolean
  /** HARDENING(R-H1): a mark / format character splits this span; never found. */
  obfuscated?: true
  /** HARDENING(R-H3): number: canonical currency code (USD, EUR, ...). */
  cur?: string
  /** HARDENING(R-M2): number: canonical measurement unit (mg, s, d, bps, ...). */
  mu?: string
  /** HARDENING(R-M2): number: one end of a range, keyed "lo..hi". */
  range?: string
  /** HARDENING(R3-5): number: a phone number's national digits. */
  phone?: string
  /** HARDENING(R3-5): number: a phone number's country code ('' when absent). */
  phoneCc?: string
  /** HARDENING(R3-10): number: named by an id noun ("Order 5000", "#2291"). */
  idTail?: true
  /** HARDENING(R3-4): number: preceded by a bound word (up to / at least ...). */
  bound?: 'lo' | 'hi'
  /** HARDENING(R-H3): number (context index only): the year of an ISO date. */
  iso?: true
  /** internal: scanner-only marker (dropped unless part of a range). */
  drop?: true
  /**
   * HARDENING(R3-1): proper_noun: a one-word name after a Hebrew/Arabic
   * honorific; the context name must end where it ends.
   */
  nameEnd?: true
}

/** HARDENING(R-M3): how an ambiguous numeric date such as 4/3/2026 is read. */
export type DateOrder = 'mdy' | 'dmy' | 'either'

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

export interface Entity {
  text: string
  normalized: string
  type: EntityType
  found: boolean
  locations: Array<[number, number]>
}

export interface ClassifyOptions {
  strict?: boolean
  minEntities?: number
  entityTypes?: EntityType[] | ['all']
  stopwords?: string[]
}

export interface ClassifyInput {
  output: string
  context: string
  options?: ClassifyOptions
}

export interface ClassifyResult {
  level: Level
  score: number
  entities: Entity[]
  explanation: string
  flagForReview: boolean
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
}

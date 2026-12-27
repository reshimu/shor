"""Public types for reshimu_shor."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

EntityType = Literal[
    "proper_noun",
    "identifier",
    "number",
    "date",
    "quoted_string",
    "citation",
    "url",
]

Level = Literal["GROUNDED", "PARTIAL", "UNGROUNDED", "INDETERMINATE"]


@dataclass(frozen=True)
class ContextSegment:
    """A piece of context with provenance.

    An untrusted segment (for example the agent's own earlier output) never
    grounds an entity.
    """

    text: str
    trusted: bool = True
    source: str | None = None


@dataclass(frozen=True)
class SourceRef:
    """Which context segment an entity was matched in."""

    index: int  # into context_segments; -1 for the plain context string
    trusted: bool  # False: the entity occurs only in an untrusted segment
    source: str | None = None


@dataclass(frozen=True)
class Entity:
    text: str
    normalized: str
    type: EntityType
    found: bool
    locations: tuple[tuple[int, int], ...]
    # "value": matched by numeric value, calendar date or canonical URL, not literally.
    matched_by: Literal["value"] | None = None
    # Only when context_segments was given; locations are then relative to that segment.
    source_ref: SourceRef | None = None


@dataclass(frozen=True)
class HallucinationSignal:
    kind: str
    text: str


@dataclass(frozen=True)
class ClassifyResult:
    level: Level
    score: float
    entities: tuple[Entity, ...]
    explanation: str
    flag_for_review: bool
    # Machine-readable reasons. Advisory kinds do not change level.
    hallucination_signals: tuple[HallucinationSignal, ...] = ()
    # Completion-claim words ("done", "sent") with no matching evidence in trusted context.
    assertion_signals: tuple[str, ...] = ()
    # Share of adjacent found pairs in an output sentence that also share a context sentence.
    cooccurrence_score: float | None = None
    no_llm_used: Literal[True] = True


Segment = str | ContextSegment | dict[str, Any]

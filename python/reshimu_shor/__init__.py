"""SHOR: deterministic, non-LLM grounding & hallucination classifier."""

from .classifier import classify
from .types import (
    ClassifyResult,
    ContextSegment,
    Entity,
    EntityType,
    HallucinationSignal,
    Level,
    SourceRef,
)

__version__ = "0.2.0"
__all__ = [
    "ClassifyResult",
    "ContextSegment",
    "Entity",
    "EntityType",
    "HallucinationSignal",
    "Level",
    "SourceRef",
    "classify",
]

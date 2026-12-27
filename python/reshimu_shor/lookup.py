# Generated from src/lookup.ts by scripts/python-port/ts2py.cjs. Do not edit: change the
# TypeScript source and run the generator again.
from __future__ import annotations

from typing import Any

from . import _js as js
from .utils import FoldLimitError, KEYCAP, foldCodePoint, isDroppedChar, isLowerU, isMark, isUpper, isWhitespace, isWordAt

_RE_1 = js.re("[0-9#*]", "")
_RE_2 = js.re("^[(\"'\\[]+", "")
_RE_3 = js.re("^\\p{L}(?:\\.\\p{L})*$", "u")


# Build a normalized view of the context:
#   - smart quotes ASCII'd
#   - whitespace runs collapsed to single space
#   - lowercased in lenient mode; preserved in strict mode
# Maintains a per-character map back to original-string offsets so found
# locations can be reported in original coordinates.
#
# HARDENING(F03/F08): the view is now also Unicode-folded, per code point, with
# the offset map preserved: compatibility forms (full-width digits, NBSP),
# non-ASCII decimal digits and zero-width characters are normalised; nikud and
# harakat are dropped; in lenient mode accents are stripped (José == Jose).
# The identical fold is applied to every entity (see normalizeText below), so
# both sides always go through the same function.
# HARDENING(R-M4): `cap` bounds the folded length (NFKC can expand one code
# point to 18); passing it throws FoldLimitError instead of allocating GBs.
def buildNormalizedContext(context: Any, strict: Any, cap: Any = None) -> Any:
    if cap is None:
        cap = js.Infinity
    chars: Any = []
    offsetMap: Any = []
    newlineCollapsedAt: Any = []
    lastWasSpace: Any = False
    cache: Any = {}
    n: Any = len(context)
    def emit(c: Any, i: Any) -> Any:
        nonlocal lastWasSpace
        if isWhitespace(c):
            if (not lastWasSpace) and (len(chars) > 0):
                chars.append(" ")
                offsetMap.append(i)
                if c == "\n":
                    newlineCollapsedAt.append(len(chars) - 1)
                lastWasSpace = True
            elif lastWasSpace and (c == "\n"):
                # Newline absorbed into a previously emitted space.
                newlineCollapsedAt.append(len(chars) - 1)
            return
        lastWasSpace = False
        chars.append(c)
        offsetMap.append(i)
    i: Any = 0
    while i < n:
        cc: Any = js.cc(context, i)
        if cc < 128:
            # ASCII fast path — identical to the original behaviour.
            raw: Any = js.ch(context, i)
            emit(raw if (strict or (cc < 65)) or (cc > 90) else raw.lower(), i)
            i += 1
            continue
        ch: Any = js.ch(context, i)
        width: Any = 1
        if ((cc >= 0xd800) and (cc <= 0xdbff)) and ((i + 1) < n):
            lo: Any = js.cc(context, i + 1)
            if (lo >= 0xdc00) and (lo <= 0xdfff):
                ch = context[i:i + 2]
                width = 2
        start: Any = i
        i += width - 1
        if isDroppedChar(ch):
            i += 1
            continue
        # Digit-group separator spaces: "4<NBSP>200<NBSP>000" reads as 4200000.
        if ((((((((cc == 0xa0) or (cc == 0x2007)) or (cc == 0x2009)) or (cc == 0x202f)) and isAsciiDigitCode(js.cc(context, start - 1))) and isAsciiDigitCode(js.cc(context, start + 1))) and isAsciiDigitCode(js.cc(context, start + 2))) and isAsciiDigitCode(js.cc(context, start + 3))) and (not isAsciiDigitCode(js.cc(context, start + 4))):
            i += 1
            continue
        # HARDENING(R3-13): a keycap mark after 0-9 / # / * is dropped (as in the output fold)
        if ((ch == KEYCAP) and (len(chars) > 0)) and _RE_1.test(js.at(chars, len(chars) - 1)):
            i += 1
            continue
        if isMark(ch):
            if not strict:
                i += 1
                continue
            # strict: compose with the previously emitted base character if possible
            last: Any = len(chars) - 1
            if (last >= 0) and (not lastWasSpace):
                composed: Any = js.normalize(js.at(chars, last) + ch, "NFC")
                if len(composed) == 1:
                    js.setidx(chars, last, composed)
                    i += 1
                    continue
            chars.append(ch)
            offsetMap.append(start)
            i += 1
            continue
        folded: Any = cache.get(ch)
        if folded is None:
            folded = foldCodePoint(ch, strict)
            cache[ch] = folded
        for k in range(len(folded)):
            emit(js.ch(folded, k), start)
        if len(chars) > cap:
            raise FoldLimitError()
        i += 1
    if len(chars) > cap:
        raise FoldLimitError()
    # Trim trailing collapsed space.
    if (len(chars) > 0) and (js.at(chars, len(chars) - 1) == " "):
        js.pop(chars)
        js.pop(offsetMap)
    normalized: Any = "".join(chars)
    sentenceRanges: Any = detectSentences(normalized, context, offsetMap, newlineCollapsedAt)
    return js.Obj(original=context, normalized=normalized, offsetMap=offsetMap, sentenceRanges=sentenceRanges)


def isAsciiDigitCode(cc: Any) -> Any:
    return (cc >= 48) and (cc <= 57)


# The lookup form of an entity: exactly the context fold, so the two sides can
# never disagree about normalisation.
def normalizeText(text: Any, strict: Any) -> Any:
    return buildNormalizedContext(text, strict).normalized


# Sentence detection on the normalized string. Boundaries are:
#   - `.` `!` `?` followed by space or EOF (decimals like "3.14" excluded)
#   - any position where a newline was collapsed AND the next non-space char in
#     the ORIGINAL (pre-lowercase) string is uppercase
def detectSentences(s: Any, original: Any, offsetMap: Any, newlineCollapsedAt: Any) -> Any:
    if len(s) == 0:
        return []
    breaks: Any = js.JSSet()
    for i in range(len(s)):
        c: Any = js.ch(s, i)
        # HARDENING(F19): CJK full stop and Arabic question mark end sentences too.
        if ((((c != ".") and (c != "!")) and (c != "?")) and (c != "\u3002")) and (c != "\u061f"):
            continue
        prev: Any = js.ch(s, i - 1) if i > 0 else ""
        next_: Any = js.ch(s, i + 1) if (i + 1) < len(s) else ""
        isDecimal: Any = ((((((c == ".") and (prev != "")) and (prev >= "0")) and (prev <= "9")) and (next_ != "")) and (next_ >= "0")) and (next_ <= "9")
        if isDecimal:
            continue
        if ((next_ == "") or (next_ == " ")) or (c == "\u3002"):
            # HARDENING(F19): "Dr. Smith", "U.S. Treasury", "e.g. the red one" — a
            # period after a known abbreviation or a single-letter initial, or one
            # followed by a lowercase word, does not end the sentence. Without this
            # strict mode rejected verbatim quotes that merely contained "Dr.".
            if ((c == ".") and (next_ == " ")) and isAbbreviationDot(s, i, original, offsetMap):
                continue
            breaks.add(i)
    for pos in newlineCollapsedAt:
        # Look at the next non-space char in normalized to find its original-coord
        # position, then check the ORIGINAL char's casing.
        j: Any = pos + 1
        while (j < len(s)) and (js.ch(s, j) == " "):
            j += 1
        if j >= len(s):
            continue
        origIdx: Any = js.at(offsetMap, j)
        if (origIdx is None) or (origIdx >= len(original)):
            continue
        if isUpper(js.ch(original, origIdx)):
            if pos > 0:
                breaks.add(pos - 1)
    sorted_: Any = js.sort(list(breaks), (lambda a, b: a - b))
    ranges: Any = []
    start: Any = 0
    for b in sorted_:
        end: Any = b + 1
        if end > start:
            ranges.append([start, end])
        start = end
        while (start < len(s)) and (js.ch(s, start) == " "):
            start += 1
    if start < len(s):
        ranges.append([start, len(s)])
    return ranges


def isAbbreviationDot(s: Any, i: Any, original: Any, offsetMap: Any) -> Any:
    # token before the dot (bounded look-back keeps this O(1) per dot)
    j: Any = i
    while ((j > 0) and ((i - j) < 8)) and (js.ch(s, j - 1) != " "):
        j -= 1
    if (j > 0) and (js.ch(s, j - 1) != " "):
        return False
    tok: Any = _RE_2.replace(s[j:i].lower(), "")
    if len(tok) == 0:
        return False
    if tok in ABBREVIATIONS:
        return True
    # single-letter initial ("J. Smith") or dotted initials ("U.S.")
    if _RE_3.test(tok):
        return True
    # next word starts lowercase in the ORIGINAL text → mid-sentence period
    origIdx: Any = js.at(offsetMap, i + 2)
    if ((i + 2) < len(s)) and (origIdx is not None):
        cp: Any = js.cp(original, origIdx)
        if (cp is not None) and isLowerU(js.from_code(cp)):
            return True
    return False


def prefixBoundary(hay: Any, idx: Any) -> Any:
    first: Any = js.cc(hay, idx)
    set_: Any = HEBREW_PREFIX if (first >= 0x05d0) and (first <= 0x05ea) else (ARABIC_PREFIX if (first >= 0x0620) and (first <= 0x064a) else None)
    if set_ is None:
        return False
    j: Any = idx - 1
    n: Any = 0
    while ((j >= 0) and (n < 3)) and (js.ch(hay, j) in set_):
        j -= 1
        n += 1
    return (n > 0) and (not isWordAt(hay, j))


def isDigitAt(s: Any, i: Any) -> Any:
    cc: Any = js.cc(s, i)
    return (cc >= 48) and (cc <= 57)


# HARDENING(F01/F10): token-boundary test used in BOTH modes, Unicode-aware
# (strict mode's ASCII-only test let "Mar" match inside "Maré"). The boundary is only
# demanded on an edge where the needle itself has a word character, so
# `$4.2M` or `"quoted"` are unaffected on their punctuation edges.
def boundaryOK(hay: Any, idx: Any, endIdx: Any, c: Any) -> Any:
    if isWordAt(hay, idx) and isWordAt(hay, idx - 1):
        if not (c.prefixTolerant and prefixBoundary(hay, idx)):
            return False
    # "47" must not match the tail of "1.47" or "1,470"
    if ((isDigitAt(hay, idx) and (idx >= 2)) and ((js.ch(hay, idx - 1) == ".") or (js.ch(hay, idx - 1) == ","))) and isDigitAt(hay, idx - 2):
        return False
    if isWordAt(hay, endIdx - 1):
        if isWordAt(hay, endIdx):
            # English plural / possessive tolerance for prose entities only:
            # "the SEC filing" still matches "the SEC filings".
            if not c.pluralTolerant:
                return False
            a: Any = js.ch(hay, endIdx)
            okS: Any = (a == "s") and (not isWordAt(hay, endIdx + 1))
            okES: Any = ((a == "e") and (js.ch(hay, endIdx + 1) == "s")) and (not isWordAt(hay, endIdx + 2))
            if (not okS) and (not okES):
                return False
        # "47" must not match the head of "47.5" or "47,000"
        if (isDigitAt(hay, endIdx - 1) and ((js.ch(hay, endIdx) == ".") or (js.ch(hay, endIdx) == ","))) and isDigitAt(hay, endIdx + 1):
            return False
    return True


# index of the sentence range containing [idx, endIdx), or -1 (binary search)
def sentenceIndexOf(ctx: Any, idx: Any, endIdx: Any) -> Any:
    r: Any = ctx.sentenceRanges
    lo: Any = 0
    hi: Any = len(r) - 1
    while lo <= hi:
        mid: Any = (lo + hi) >> 1
        range_: Any = r[mid]
        if range_[1] <= idx:
            lo = mid + 1
        elif range_[0] > idx:
            hi = mid - 1
        else:
            return mid if endIdx <= range_[1] else (-1)
    return -1


# Internal search returning normalized-coordinate hits.
#   constraints.tokenBoundary   — require token-aligned matches
#   constraints.singleSentence  — strict mode: match inside one sentence
#   constraints.pluralTolerant  — allow a trailing "s"/"es" (prose entities)
#   constraints.prefixTolerant  — allow Hebrew/Arabic one-letter prefixes
#   constraints.maxHits         — cap on recorded locations (default 1000)
#   constraints.budget          — { left: number } shared work budget
def findHits(needle: Any, ctx: Any, constraints: Any) -> Any:
    if (len(needle) == 0) or (len(needle) > len(ctx.normalized)):
        return []
    hay: Any = ctx.normalized
    out: Any = []
    maxHits: Any = constraints.maxHits if constraints.maxHits is not None else 1000
    budget: Any = constraints.budget
    from_: Any = 0
    while from_ <= (len(hay) - len(needle)):
        idx: Any = js.find(hay, needle, from_)
        if idx == (-1):
            break
        endIdx: Any = idx + len(needle)
        if constraints.tokenBoundary and (not boundaryOK(hay, idx, endIdx, constraints)):
            # HARDENING(F16): rejected candidates used to cost O(needle) each with
            # no bound (overlapping periodic matches → quadratic). Charge them to a
            # per-call work budget and stop (→ "not found", fail closed) when spent.
            if budget is not None:
                budget.left -= len(needle)
                if budget.left < 0:
                    break
            from_ = idx + 1
            continue
        if constraints.singleSentence and (sentenceIndexOf(ctx, idx, endIdx) == (-1)):
            if budget is not None:
                budget.left -= len(needle)
                if budget.left < 0:
                    break
            from_ = idx + 1
            continue
        out.append([idx, endIdx])
        if len(out) >= maxHits:
            break
        from_ = endIdx
    return out


def toOriginal(ctx: Any, hit: Any) -> Any:
    origStart: Any = js.nv(js.at(ctx.offsetMap, hit[0]), 0)
    last: Any = js.nv(js.at(ctx.offsetMap, hit[1] - 1), origStart)
    # a folded astral character occupies two UTF-16 units in the original
    hi: Any = js.cc(ctx.original, last)
    origEnd: Any = last + (2 if (hi >= 0xd800) and (hi <= 0xdbff) else 1)
    return [origStart, origEnd]


# Find all substring occurrences of `needle` in `ctx.normalized`, returning
# half-open [start, end) pairs in *original* coordinates. Non-overlapping.
def findAll(needle: Any, ctx: Any, constraints: Any) -> Any:
    return [toOriginal(ctx, h) for h in findHits(needle, ctx, constraints)]


# HARDENING(F19): abbreviations whose trailing '.' is not a sentence end.
ABBREVIATIONS: Any = js.JSSet(["dr", "mr", "mrs", "ms", "prof", "sr", "jr", "st", "vs", "etc", "inc", "ltd", "co", "corp", "no", "fig", "approx", "dept", "est", "gov", "gen", "col", "lt", "sgt", "rev", "hon", "mt", "e.g", "i.e", "a.m", "p.m", "cf", "al"])
# HARDENING(F03): one-letter proclitics that attach to the front of a Hebrew or
# Arabic word ("ל" + "אלביט" = "לאלביט"). A match directly preceded by up to
# three of these (and then a real boundary) still counts as token-aligned.
HEBREW_PREFIX: Any = js.JSSet(["\u05d5", "\u05d4", "\u05d1", "\u05dc", "\u05de", "\u05e9", "\u05db"])
ARABIC_PREFIX: Any = js.JSSet(["\u0648", "\u0628", "\u0644", "\u0641", "\u0643", "\u0627"])

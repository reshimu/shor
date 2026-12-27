# Generated from src/utils.ts by scripts/python-port/ts2py.cjs. Do not edit: change the
# TypeScript source and run the generator again.
from __future__ import annotations

from typing import Any

from . import _js as js

_RE_1 = js.re("\\s+", "g")
_RE_2 = js.re("\\p{Zs}", "u")
_RE_3 = js.re("[\\u{2028}\\u{2029}]", "gu")
_RE_4 = js.re("\\u{2212}", "gu")
_RE_5 = js.re("[^\\S\\n\\r\\t\\f\\v ]", "g")
_RE_6 = js.re("[^\\x00-\\x7F]", "gu")


def replaceSmartQuote(c: Any) -> Any:
    return js.nv(js.get(SMART_QUOTE_MAP, c), c)


def normalizeSmartQuotes(s: Any) -> Any:
    out: Any = ""
    for i in range(len(s)):
        c: Any = js.ch(s, i)
        out += js.nv(js.get(SMART_QUOTE_MAP, c), c)
    return out


def isWhitespace(c: Any) -> Any:
    return (((((c == " ") or (c == "\t")) or (c == "\n")) or (c == "\r")) or (c == "\x0c")) or (c == "\x0b")


def isLetter(c: Any) -> Any:
    cc: Any = js.cc(c, 0)
    return ((cc >= 65) and (cc <= 90)) or ((cc >= 97) and (cc <= 122))


def isDigit(c: Any) -> Any:
    cc: Any = js.cc(c, 0)
    return (cc >= 48) and (cc <= 57)


def isUpper(c: Any) -> Any:
    cc: Any = js.cc(c, 0)
    return (cc >= 65) and (cc <= 90)


def isWordChar(c: Any) -> Any:
    if (c == "_") or (c == "$"):
        return True
    return isLetter(c) or isDigit(c)


def collapseWhitespace(s: Any) -> Any:
    return _RE_1.replace(s, " ").strip(js.WS)


# Unicode token-boundary test: is the code point at UTF-16 index `i` of `s` a
# letter, digit, combining mark or underscore? ASCII fast path first.
def isWordAt(s: Any, i: Any) -> Any:
    if (i < 0) or (i >= len(s)):
        return False
    cc: Any = js.cc(s, i)
    if cc < 128:
        return ((((cc >= 48) and (cc <= 57)) or ((cc >= 65) and (cc <= 90))) or ((cc >= 97) and (cc <= 122))) or (cc == 95)
    # Low surrogate: test the whole code point that started one unit earlier.
    if ((cc >= 0xdc00) and (cc <= 0xdfff)) and (i > 0):
        cp: Any = js.cp(s, i - 1)
        if (cp is not None) and (cp > 0xffff):
            return UNI_WORD_RE.test(js.from_code(cp))
    cp_2: Any = js.cp(s, i)
    return (cp_2 is not None) and UNI_WORD_RE.test(js.from_code(cp_2))


def isUpperU(c: Any) -> Any:
    return (c != "") and UNI_UPPER_RE.test(c)


def isLowerU(c: Any) -> Any:
    return (c != "") and UNI_LOWER_RE.test(c)


# HARDENING(R-H2): invisibles removed, nothing else changed (URL canonicalisation).
def stripInvisible(s: Any) -> Any:
    return INVISIBLE_RE_G.replace(s, "") if NON_ASCII_RE.test(s) else s


def isDroppedChar(c: Any) -> Any:
    return DROP_RE.test(c)


def asciiDigitFor(cp: Any) -> Any:
    # Unicode decimal digits come in contiguous runs of ten (0..9).
    v: Any = 0
    while (v < 9) and ND_RE.test(js.from_code((cp - v) - 1)):
        v += 1
    return js.from_code(48 + v)


# Fold ONE code point (given as a string) to its lookup form.
#   lenient: NFKD, combining marks stripped, lowercased  (José == jose)
#   strict : NFKC, case and accents preserved
# Either way: full-width forms and exotic spaces go to ASCII, non-ASCII decimal
# digits go to 0-9, the Unicode minus goes to '-', typographic quotes to ASCII.
def foldCodePoint(ch: Any, strict: Any) -> Any:
    q: Any = js.get(SMART_QUOTE_MAP, ch)
    if q is not None:
        return q
    if (ch == "\u2028") or (ch == "\u2029"):
        return "\n"
    if ch == "\u2212":
        return "-"
    t: Any = None
    try:
        t = js.normalize(ch, "NFKC" if strict else "NFKD")
    except Exception:
        t = ch
    if not strict:
        t = MARK_RE_G.replace(t, "").lower()
    out: Any = ""
    for p in t:
        cp: Any = js.cp(p, 0)
        if (cp > 127) and ND_RE.test(p):
            out += asciiDigitFor(cp)
        elif (cp > 127) and _RE_2.test(p):
            out += " "
        else:
            out += js.nv(js.get(SMART_QUOTE_MAP, p), p)
    return out


def isMark(ch: Any) -> Any:
    return MARK_RE.test(ch)


# HARDENING(F08): fold the agent OUTPUT before extraction. Case, accents and
# quote glyphs are preserved (the scanners need them); compatibility forms
# (full-width digits, NBSP, thin space), non-ASCII digits, zero-width
# characters, nikud/harakat and digit-group spaces are normalised away so they
# cannot be used to hide an entity from the scanners.
# HARDENING(R-M4): NFKC can expand one code point to 18 (U+FDFA), so the
# length check before the fold did not bound the work: 199,999 x U+FDFA took
# 2.4 s. The fold now runs in chunks cut at normalisation-safe boundaries and
# returns null as soon as the folded text passes `cap`.
def foldOutput(s: Any, cap: Any = None) -> Any:
    if cap is None:
        cap = js.Infinity
    if not NON_ASCII_RE.test(s):
        return s
    t: Any = nfkcCapped(GROUP_SPACE_RE.replace(s, ""), cap)
    if t is None:
        return None
    t = _RE_5.replace(_RE_4.replace(_RE_3.replace(KEYCAP_RE_G.replace(DROP_RE_G.replace(t, ""), ""), "\n"), "-"), " ")
    if NON_ASCII_RE.test(t):
        t = _RE_6.replace_fn(t, lambda p: asciiDigitFor(js.cp(p, 0)) if ND_RE.test(p) else p, 1)
    return t


def nfkcSafe(s: Any) -> Any:
    try:
        return js.normalize(s, "NFKC")
    except Exception:
        return s


def safeChunkStart(s: Any, j: Any) -> Any:
    cc: Any = js.cc(s, j)
    if cc < 0x80:
        return True
    if (cc >= 0xdc00) and (cc <= 0xdfff):
        return False
    cp: Any = js.cp(s, j)
    return not UNSAFE_START_RE.test(js.from_code(cp))


def nfkcCapped(s: Any, cap: Any) -> Any:
    if len(s) <= NFKC_CHUNK:
        r: Any = nfkcSafe(s)
        return None if len(r) > cap else r
    parts: Any = []
    len_: Any = 0
    i: Any = 0
    while i < len(s):
        j: Any = min(len(s), i + NFKC_CHUNK)
        while (j < len(s)) and (not safeChunkStart(s, j)):
            j += 1
        r = nfkcSafe(s[i:j])
        len_ += len(r)
        if len_ > cap:
            return None
        parts.append(r)
        i = j
    return "".join(parts)


# HARDENING(R-M4): thrown by buildNormalizedContext when the folded context
# passes its budget; classify() turns it into a flagged `input_too_large`.
class FoldLimitError(Exception):
    pass


# Small primitives used by the extractor, lookup, and classifier.
# No runtime deps; no I/O.
DEFAULT_STOPWORDS: Any = js.JSSet(["a", "an", "the", "i", "you", "he", "she", "it", "we", "they", "me", "him", "her", "us", "them", "my", "your", "his", "our", "their", "is", "are", "was", "were", "be", "have", "has", "had", "do", "did", "and", "or", "but", "not", "of", "in", "on", "at", "to", "for", "with", "by", "as"])
# HARDENING(F13): the 42-word list above is the documented default and is left
# untouched. This second built-in list holds sentence-initial function words
# ("However", "This", "Please", ...) that the single-capitalised-word heuristic
# mistook for proper nouns. It is applied only when the caller did NOT pass
# `options.stopwords` (which stays fully substitutive, as documented).
FUNCTION_WORDS: Any = js.JSSet(["this", "that", "these", "those", "there", "here", "then", "thus", "hence", "however", "therefore", "moreover", "furthermore", "meanwhile", "otherwise", "additionally", "also", "although", "though", "because", "since", "while", "when", "where", "what", "which", "who", "whom", "whose", "why", "how", "if", "unless", "until", "once", "after", "before", "during", "between", "so", "yet", "nor", "either", "neither", "both", "each", "every", "all", "any", "some", "most", "many", "much", "more", "less", "few", "several", "no", "none", "nothing", "something", "anything", "everything", "someone", "anyone", "everyone", "nobody", "please", "thanks", "thank", "sorry", "hello", "hi", "hey", "dear", "yes", "ok", "okay", "sure", "great", "good", "well", "now", "next", "first", "second", "third", "finally", "lastly", "overall", "instead", "note", "notes", "summary", "update", "step", "steps", "result", "results", "done", "task", "error", "warning", "success", "status", "todo", "let", "lets", "will", "would", "should", "could", "can", "may", "might", "must", "shall", "does", "did", "done", "been", "being", "am", "from", "into", "onto", "over", "under", "about", "above", "below", "through", "without", "within", "against", "per", "via", "upon", "than", "only", "just", "still", "even", "again", "already", "always", "never", "its", "mine", "yours", "ours", "theirs", "myself", "yourself", "itself", "based", "given", "according", "regarding", "using", "see", "use", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december", "today", "tomorrow", "yesterday", "i'll", "i've", "i'm", "i'd", "it's", "that's", "there's", "here's", "let's", "what's", "don't", "doesn't", "didn't", "can't", "won't", "isn't", "aren't", "wasn't", "weren't", "we'll", "we've", "we're", "you'll", "you've", "you're", "they'll", "they've", "they're"])
# HARDENING(R-M1): imperative sentence openers ("Call Foo now", "Ask Dana").
# A sentence-initial name span whose first word is one of these (or a
# function / calendar word) is also looked up without it.
IMPERATIVES: Any = js.JSSet(["call", "ask", "tell", "email", "contact", "send", "ping", "message", "notify", "check", "meet", "invite", "cc", "remind", "schedule", "text", "phone", "forward", "reply", "thank", "welcome", "introduce", "escalate", "assign", "add", "loop", "follow", "visit", "open", "try", "talk", "reach", "book", "pay", "wire", "refund", "approve", "review", "congratulate"])
SMART_QUOTE_MAP: Any = {"\u201c": "\"", "\u201d": "\"", "\u2018": "'", "\u2019": "'", "\u00ab": "\"", "\u00bb": "\"", "\u2032": "'", "\u2033": "\"", "\u201e": "\"", "\u201f": "\"", "\u201a": "'", "\u201b": "'", "\u2039": "'", "\u203a": "'", "\u05f4": "\"", "\u05f3": "'", "\u300c": "\"", "\u300d": "\"", "\u300e": "\"", "\u300f": "\""}
# ────────────────────────────────────────────────────────────────────────────
# HARDENING(F01/F03/F10): Unicode-aware primitives.
# ────────────────────────────────────────────────────────────────────────────
UNI_WORD_RE: Any = js.re("[\\p{L}\\p{N}\\p{M}]", "u")
UNI_UPPER_RE: Any = js.re("\\p{Lu}", "u")
UNI_LOWER_RE: Any = js.re("\\p{Ll}", "u")
# Characters removed on BOTH sides before anything else looks at the text:
# zero-width / bidi / soft-hyphen format characters (an agent can splice them
# into "Jo<ZWSP>hn" to dodge extraction), Hebrew nikud + cantillation, Arabic
# harakat and tatweel (pointed and unpointed spellings must compare equal).
# HARDENING(R-H1): the hand-written zero-width list missed most invisible
# characters (U+034F CGJ, variation selectors U+FE00-FE0F, tags U+E0000-E0FFF,
# U+180E, U+061C ALM, Hangul fillers ...): "$5<CGJ>000" was read as "$5" and
# grounded by "$5 fee". Every Default_Ignorable_Code_Point, plus the Hangul
# fillers and U+061C, is now removed on both sides.
INVISIBLE_SRC: Any = "\\p{Default_Ignorable_Code_Point}\\u{061C}\\u{3164}\\u{115F}\\u{1160}\\u{FFA0}"
DROP_RE: Any = js.re("[" + INVISIBLE_SRC + "\\u{0591}-\\u{05BD}\\u{05BF}\\u{05C1}\\u{05C2}\\u{05C4}\\u{05C5}\\u{05C7}\\u{064B}-\\u{065F}\\u{0670}\\u{0640}]", "u")
DROP_RE_G: Any = js.re(DROP_RE.source, "gu")
INVISIBLE_RE_G: Any = js.re("[" + INVISIBLE_SRC + "]", "gu")
KEYCAP_RE_G: Any = js.re("(?<=[0-9#*])\\u{20E3}", "gu")
KEYCAP: Any = "\u20e3"
MARK_RE: Any = js.re("\\p{M}", "u")
MARK_RE_G: Any = js.re("\\p{M}", "gu")
ND_RE: Any = js.re("\\p{Nd}", "u")
NON_ASCII_RE: Any = js.re("[^\\x00-\\x7F]", "")
# "4 200 000" written with NBSP / thin / narrow no-break spaces as the
# thousands separator. Only those dedicated separator spaces are joined; an
# ordinary space between digit groups is left alone ("rows 3 200 100").
GROUP_SPACE_RE: Any = js.re("(?<=\\d)[\\u{00A0}\\u{2007}\\u{2009}\\u{202F}](?=\\d{3}(?!\\d))", "gu")
# HARDENING(R-M4): NFKC in bounded chunks. A chunk is cut only before a code
# point that can neither reorder with nor compose onto what precedes it
# (ASCII, or a non-mark outside the Hangul jamo vowel/trailing blocks), so the
# result equals normalising the whole string. Returns null once the folded
# length passes `cap`.
NFKC_CHUNK: Any = 2048
UNSAFE_START_RE: Any = js.re("[\\p{M}\\u{1160}-\\u{11FF}\\u{D7B0}-\\u{D7FF}]", "u")

# Generated from src/extractor.ts by scripts/python-port/ts2py.cjs. Do not edit: change the
# TypeScript source and run the generator again.
from __future__ import annotations

from typing import Any

from . import _js as js
from .utils import DEFAULT_STOPWORDS, FUNCTION_WORDS, isLowerU, isUpperU, isWordAt, stripInvisible

_RE_1 = js.re("^([a-z][a-z0-9+.-]*):\\/\\/", "i")
_RE_2 = js.re("[A-Z]+", "g")
_RE_3 = js.re("[^\\x00-\\x7F]", "")
_RE_4 = js.re("^www\\.", "")
_RE_5 = js.re("\\.$", "")
_RE_6 = js.re("^[a-z]{2,}$", "i")
_RE_7 = js.re("https?:\\/\\/[^\\s<>\"'`)\\]]+", "gi")
_RE_8 = js.re("[a-z0-9][a-z0-9.\\-]*(?:\\/[^\\s<>\"'`)\\]]*)?", "gi")
_RE_9 = js.re("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$", "i")
_RE_10 = js.re("\\s", "")
_RE_11 = js.re("\\s+", "")
_RE_12 = js.re("[.'\\u2019]+$", "u")
_RE_13 = js.re("\\p{Nd}", "u")
_RE_14 = js.re("^[\"'\\u2018\\u201C(\\[]", "u")
_RE_15 = js.re("^\\p{Lu}", "u")
_RE_16 = js.re("[A-Za-z0-9_]", "")
_RE_17 = js.re("[a-zA-Z0-9_\\-./]+", "g")
_RE_18 = js.re("^\\d+(?:\\/\\d+)+$", "")
_RE_19 = js.re("[A-Za-z0-9_]+", "g")
_RE_20 = js.re("^\\d+[A-Za-z]+$", "")
_RE_21 = js.re("^(?:FY\\d{2,4}|Q[1-4])$", "")
_RE_22 = js.re("(?<![\\p{L}\\p{N}_-])\\p{L}[\\p{L}\\p{N}]{0,15}-\\d{1,24}(?![\\p{L}\\p{N}_-])", "gu")
_RE_23 = js.re("\\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\\b", "g")
_RE_24 = js.re("\\b[a-z][a-z0-9]*(?:[A-Z][a-z0-9]+)+\\b", "g")
_RE_25 = js.re("\\bv\\d{1,6}(?:\\.\\d{1,6}){1,6}\\b", "gi")
_RE_26 = js.re("\\b(\\d{4})-(\\d{2})-(\\d{2})(?=T\\d{2}|\\b)", "gi")
_RE_27 = js.re("(?<![\\d./])(\\d{1,2})([/.])(\\d{1,2})\\2(\\d{4}|\\d{2})(?![\\d/]|\\.\\d)", "g")
_RE_28 = js.re("\\b\\d{1,12}\\s{1,4}(?:days?|weeks?|months?|years?|hours?|minutes?|seconds?)(?:\\s{1,4}ago)?\\b", "gi")
_RE_29 = js.re("0+$", "")
_RE_30 = js.re("^0+(?=\\d)", "")
_RE_31 = js.re("\\d+", "g")
_RE_32 = js.re(",", "g")
_RE_33 = js.re("^[A-Za-z]+$", "")
_RE_34 = js.re("^\\s+$", "")
_RE_35 = js.re("^\\+(\\d{1,3})[ .-]?", "")
_RE_36 = js.re("\\D", "g")
_RE_37 = js.re("\\d", "")
_RE_38 = js.re("\\p{L}", "u")
_RE_39 = js.re("^[A-Za-z]{3}$", "")
_RE_40 = js.re("[cfCF]", "")
_RE_41 = js.re("^\\s{1,3}points?\\b", "i")
_RE_42 = js.re("[ -]+", "")
_RE_43 = js.re("[a-z]{3}", "i")
_RE_44 = js.re("[\u05f4]", "g")
_RE_45 = js.re("[\u05f3\u2019]", "g")
_RE_46 = js.re("\u2019", "g")
_RE_47 = js.re("[\\p{L}\\p{M}\\p{N}_]+(?:['\u2019\"\u05f4\u05f3][\\p{L}\\p{M}\\p{N}_]+)*['\u05f3]?", "gu")
_RE_48 = js.re("['\u2019]s$", "")
_RE_49 = js.re("[\\p{N}_]", "u")
_RE_50 = js.re("^[ \\t]{1,3}$", "")
_RE_51 = js.re("^[ \\t]*\\|?[ \\t]*:?-{3,}", "")
_RE_52 = js.re("^\\p{Lu}\\p{Ll}+\\p{Lu}", "u")
_RE_53 = js.re("^(?:Mc|Mac|De|Di|Da|Du|La|Le|Van|Von|Fitz)\\p{Lu}", "u")
_RE_54 = js.re("\\d+\\s+(?:days?|weeks?|months?|years?|hours?|minutes?|seconds?)$", "i")


def extract(output: Any, stopwords: Any, functionWords: Any = None) -> Any:
    if functionWords is None:
        functionWords = FUNCTION_WORDS
    if len(output) == 0:
        return []
    candidates: Any = []
    collect(candidates, scanEmails(output))
    collect(candidates, scanUrls(output))
    collect(candidates, scanQuotedStrings(output))
    collect(candidates, scanCitations(output))
    collect(candidates, scanIdentifiers(output))
    collect(candidates, scanDates(output))
    collect(candidates, scanNumbers(output))
    collect(candidates, scanProperNouns(output, stopwords, functionWords))
    applyDateNumberTiebreaker(candidates, output)
    resolved: Any = resolveOverlaps(candidates)
    # HARDENING(R-H1): a mark or format character left INSIDE a number or a
    # name after the fold (invisibles are already gone) splits it for every
    # scanner: "$5<U+0301>000" read as "$5". Such a span is emitted whole, as an
    # entity that can never be found (fail closed); the scanners' pieces of it
    # are dropped.
    obf: Any = obfuscatedSpans(output) if NON_ASCII.test(output) else []
    if len(obf) == 0:
        return resolved
    kept: Any = [e for e in resolved if (not any(((e.start < o.end) and (o.start < e.end)) for o in obf))]
    return js.sort((kept + obf), (lambda a, b: a.start - b.start))


def obfuscatedSpans(s: Any) -> Any:
    raw: Any = []
    for re, type_, *_ in js.arr([[OBF_DIGIT_RE, "number"], [OBF_LETTER_RE, "proper_noun"]]):
        for m in re.match_all(s):
            # widen to the whole visible (whitespace-delimited) token
            a: Any = m.start()
            b: Any = m.start() + len(m[0])
            while ((a > 0) and (a > (m.start() - SPAN))) and (not SPACE_RE.test(js.ch(s, a - 1))):
                a -= 1
            while ((b < len(s)) and (b < (m.start() + SPAN))) and (not SPACE_RE.test(js.ch(s, b))):
                b += 1
            while (b > (a + 1)) and URL_TRAILING.test(js.ch(s, b - 1)):
                b -= 1
            while (a < (b - 1)) and (js.ch(s, a) in "\"'(["):
                a += 1
            raw.append([a, b, type_])
    js.sort(raw, (lambda x, y: x[0] - y[0]))
    out: Any = []
    for a, b, type_, *_ in raw:
        last: Any = js.at(out, len(out) - 1)
        if (last is not None) and (a < last.end):
            if b > last.end:
                last.end = b
                last.text = s[last.start:b]
            continue
        out.append(js.Obj(text=s[a:b], type=type_, start=a, end=b, obfuscated=True))
    return out


def collect(into: Any, items: Any) -> Any:
    for e in items:
        into.append(js.merge([e], priority=js.get(PRIORITY, e.type)))


# HARDENING(F12): canonical URL parts, used to compare URLs on BOTH sides
# (output entity vs URLs scanned from the context) instead of raw substring.
# Scheme and a leading "www." are ignored, host is lowercased, the query is
# compared as a sorted parameter list, a trailing slash is dropped.
# HARDENING(R-H2/R-L6): canonicalised from the raw text (NFC, invisibles
# stripped) in both modes. Only ASCII is lowercased in the host — it is never
# accent-folded ("paypál.com" stayed "paypal.com" in lenient mode) — and a
# non-ASCII host compares by its punycode form. The scheme is kept; the path
# keeps its case.
def canonUrl(text: Any) -> Any:
    t: Any = js.normalize(stripInvisible(text), "NFC")
    sm: Any = _RE_1.exec(t)
    scheme: Any = sm[1].lower() if sm is not None else ""
    if sm is not None:
        t = t[len(sm[0]):]
    frag: Any = ""
    h: Any = t.find("#")
    if h != (-1):
        frag = t[h + 1:]
        t = t[0:h]
    query: Any = ""
    q: Any = t.find("?")
    if q != (-1):
        query = "&".join(js.sort([p for p in js.split(t[q + 1:], "&") if p != ""]))
        t = t[0:q]
    slash: Any = t.find("/")
    host: Any = t if slash == (-1) else t[0:slash]
    path: Any = "" if slash == (-1) else t[slash:]
    # userinfo: "https://paypal.com@evil.io/" is a URL on evil.io
    at: Any = host.rfind("@")
    if at != (-1):
        host = host[at + 1:]
    host = _RE_2.replace_fn(host, lambda c: c.lower(), 1)
    if _RE_3.test(host):
        host = punycodeHost(host)
    host = _RE_5.replace(_RE_4.replace(host, ""), "")
    while path.endswith("/"):
        path = path[0:-1]
    return js.Obj(scheme=scheme, host=host, path=path, query=query, frag=frag)


# IDN host → its ASCII (punycode) form via the WHATWG URL parser; a host it
# rejects is kept as written (it then matches only itself).
def punycodeHost(host: Any) -> Any:
    try:
        port = js.re(":\\d{1,5}$", "").exec(host)
        h = js.ascii_host(host[:-len(port[0])] if port is not None else host)
        return h + port[0] if port is not None else h
    except ValueError:
        return host


def scanEmails(s: Any) -> Any:
    out: Any = []
    if "@" not in s:
        return out
    for m in EMAIL_RE.match_all(s):
        text: Any = m[0]
        while text.endswith("."):
            text = text[0:-1]
        tld: Any = text[text.rfind(".") + 1:]
        if (not _RE_6.test(tld)) or text.startswith("."):
            continue
        out.append(js.Obj(text=text, type="url", start=m.start(), end=m.start() + len(text)))
    return out


def scanUrls(s: Any) -> Any:
    out: Any = []
    # http(s)://...
    protoRe: Any = _RE_7.fresh()
    for m in protoRe.match_all(s):
        if m.start() is None:
            continue
        start: Any = m.start()
        end: Any = start + len(m[0])
        while (end > start) and URL_TRAILING.test(js.ch(s, end - 1)):
            end -= 1
        out.append(js.Obj(text=s[start:end], type="url", start=start, end=end))
    # Bare-domain forms: require either a slash path or a known TLD ending.
    # HARDENING(F16): the original `\b([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}`
    # has a nested quantifier that backtracks catastrophically on "a-a-a-a-…" and
    # "a.a.a.a…" (>20 s on 200 KB). Replaced by one linear run-matcher plus label
    # validation in code. The containment test against protocol URLs was
    # O(urls²); it is now a single forward pointer.
    runRe: Any = _RE_8.fresh()
    nProto: Any = len(out)
    p: Any = 0
    for m in runRe.match_all(s):
        if m.start() is None:
            continue
        start = m.start()
        if isWordAt(s, start - 1):
            continue
        run: Any = m[0]
        slash: Any = run.find("/")
        host: Any = run if slash == (-1) else run[0:slash]
        withPath: Any = slash != (-1)
        # drop trailing junk / labels until the host ends in an all-letter TLD
        labels: Any = js.split(host, ".")
        dropped: Any = False
        while (len(labels) > 0) and (not _RE_6.test(js.at(labels, len(labels) - 1))):
            js.pop(labels)
            dropped = True
        if dropped:
            withPath = False
        if len(labels) < 2:
            continue
        if (not all(_RE_9.test(l) for l in labels)):
            continue
        host = ".".join(labels)
        end = start + (len(run) if withPath else len(host))
        while (end > start) and URL_TRAILING.test(js.ch(s, end - 1)):
            end -= 1
        text: Any = s[start:end]
        hasPath: Any = "/" in text
        tld: Any = js.pop(js.split(js.split(text, "/")[0], ".")).lower()
        if (not hasPath) and (not (tld in KNOWN_TLDS)):
            continue
        # Skip if this overlaps with a protocol URL already captured.
        while (p < nProto) and (out[p].end < end):
            p += 1
        if ((p < nProto) and (out[p].start <= start)) and (out[p].end >= end):
            continue
        out.append(js.Obj(text=text, type="url", start=start, end=end))
    return out


def isHebrewAt(s: Any, i: Any) -> Any:
    cc: Any = js.cc(s, i)
    return (cc >= 0x05d0) and (cc <= 0x05ea)


def scanQuotedStrings(s: Any) -> Any:
    out: Any = []
    i: Any = 0
    while i < len(s):
        c: Any = js.ch(s, i)
        closers: Any = js.get(QUOTE_CLOSERS, c)
        if closers is None:
            i += 1
            continue
        # Apostrophe-in-contraction guard: `'` preceded by a word char (e.g. "I'll")
        # is not a quote opener.
        # HARDENING(F03): word-char tests are Unicode-aware ("José's", "l'été").
        if (((c == "'") or (c == "\u2018")) and (i > 0)) and isWordAt(s, i - 1):
            i += 1
            continue
        # HARDENING(F03): a double quote between two Hebrew letters is the
        # gershayim of an abbreviation (ד"ר, סה"כ, ש"ח), not a quotation mark.
        if (((c == "\"") or (c == "\u05f4")) and isHebrewAt(s, i - 1)) and isHebrewAt(s, i + 1):
            i += 1
            continue
        j: Any = i + 1
        while j < len(s):
            d: Any = js.ch(s, j)
            if (d == "\\") and ((j + 1) < len(s)):
                j += 2
                continue
            if d in closers:
                # For single quotes, an apostrophe inside a word (e.g. "don't") is not a
                # closer. Surrounded-by-word-chars → skip.
                if (((((d == "'") or (d == "\u2019")) and (j > 0)) and ((j + 1) < len(s))) and isWordAt(s, j - 1)) and isWordAt(s, j + 1):
                    j += 1
                    continue
                if (((d == "\"") or (d == "\u05f4")) and isHebrewAt(s, j - 1)) and isHebrewAt(s, j + 1):
                    j += 1
                    continue
                break
            j += 1
        start: Any = i
        end: Any = (j + 1) if j < len(s) else len(s)
        if (end - start) > 2:
            out.append(js.Obj(text=s[start:end], type="quoted_string", start=start, end=end))
        i = end
    return out


def scanCitations(s: Any) -> Any:
    out: Any = []
    lower: Any = s.lower()
    # toLowerCase can change length for a few code points; offsets would drift.
    src: Any = lower if len(lower) == len(s) else s
    for phrase in CITATION_PHRASES:
        from_: Any = 0
        while from_ < len(src):
            idx: Any = js.find(src, phrase, from_)
            if idx == (-1):
                break
            # Word boundary before the phrase
            if (idx > 0) and isWordAt(s, idx - 1):
                from_ = idx + 1
                continue
            # Skip leading whitespace after the phrase
            t: Any = idx + len(phrase)
            while (t < len(s)) and _RE_10.test(js.ch(s, t)):
                t += 1
            # Collect up to 6 tokens, stopping at clause/sentence terminators.
            # HARDENING(F16): also stop after SPAN characters so one citation can
            # never swallow an arbitrarily long whitespace-free blob.
            tokens: Any = 0
            inWord: Any = False
            endIdx: Any = t
            while (endIdx < len(s)) and ((endIdx - t) < SPAN):
                if isCitationStop(s, endIdx):
                    break
                ch: Any = js.ch(s, endIdx)
                isSp: Any = _RE_10.test(ch)
                if (not isSp) and (not inWord):
                    tokens += 1
                    if tokens > 6:
                        break
                    inWord = True
                elif isSp and inWord:
                    inWord = False
                endIdx += 1
            while (endIdx > t) and _RE_10.test(js.ch(s, endIdx - 1)):
                endIdx -= 1
            if (endIdx > t) and (not genericSource(s[t:endIdx])):
                out.append(js.Obj(text=s[t:endIdx], type="citation", start=t, end=endIdx))
            from_ = idx + len(phrase)
    return out


def genericSource(text: Any) -> Any:
    toks: Any = [t for t in _RE_11.split(text) if t != ""]
    i: Any = 0
    while (i < len(toks)) and (toks[i].lower() in SOURCE_LEAD):
        i += 1
    n: Any = 0
    while i < len(toks):
        w: Any = _RE_12.replace(toks[i], "").lower()
        if not (w in GENERIC_SOURCE):
            break
        n += 1
        i += 1
    if n == 0:
        return False
    if i == len(toks):
        return True
    # what follows is a title / id ("8830", "\"Refund policy\"", "KB-1042",
    # "Refunds") or plain prose ("for details", "I see")
    next_: Any = toks[i]
    return ((not _RE_13.test(next_)) and (not _RE_14.test(next_))) and ((next_ == "I") or (not _RE_15.test(next_)))


def isCitationStop(s: Any, idx: Any) -> Any:
    ch: Any = js.ch(s, idx)
    if ((((ch == ",") or (ch == ";")) or (ch == "!")) or (ch == "?")) or (ch == "\n"):
        return True
    if ch == ".":
        prev: Any = js.ch(s, idx - 1) if idx > 0 else ""
        next_: Any = js.ch(s, idx + 1) if (idx + 1) < len(s) else ""
        isDecimal: Any = (((prev >= "0") and (prev <= "9")) and (next_ >= "0")) and (next_ <= "9")
        return not isDecimal
    return False


def isAsciiWord(c: Any) -> Any:
    return (c != "") and _RE_16.test(c)


# HARDENING(F16): linear replacement for
#   /(?:\.{1,2}\/|\/)[a-zA-Z0-9_\-./]+|\b[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_\-./]+)+/g
# whose second alternative re-scanned "a-a-a-a-…" from every hyphen. Each
# maximal run of path characters is matched once and the start of the path
# inside the run is computed in code (same leftmost-match result).
def scanPaths(s: Any, candidates: Any) -> Any:
    runRe: Any = _RE_17.fresh()
    for m in runRe.match_all(s):
        if m.start() is None:
            continue
        run: Any = m[0]
        slash: Any = run.find("/")
        if (slash == (-1)) or (slash == (len(run) - 1)):
            continue
        dot: Any = (-1) if slash == 0 else js.rfind(run, ".", slash - 1)
        p: Any = None
        if slash == 0:
            p = 0
        elif dot == (slash - 1):
            # "./x" or "../x"
            p = (dot - 1) if (dot >= 1) and (js.ch(run, dot - 1) == ".") else dot
        else:
            p = dot + 1
            while (p < slash) and (not isAsciiWord(js.ch(run, p))):
                p += 1
        text: Any = run[p:]
        # HARDENING(F11): a sentence-final period is not part of the path
        # ("…in src/app." / "due 3/4/2026."), and purely numeric slash forms
        # (fractions, dates) are not identifiers — dates are handled by scanDates.
        while (len(text) > 1) and text.endswith("."):
            text = text[0:-1]
        if _RE_18.test(text):
            continue
        if (len(text) < 2) or (text == "/"):
            continue
        # HARDENING(F14): everyday slash words are not file paths.
        if text.lower() in SLASH_WORDS:
            continue
        start: Any = m.start() + p
        candidates.append(js.Obj(text=text, type="identifier", start=start, end=start + len(text)))


# HARDENING(F25): alphanumeric codes (order ids, commit hashes, ticket keys):
# "ORD12345", "a1b2c3d4". The original extracted only the digit runs inside
# them ("2", "3", "4") and matched those as raw substrings.
def scanCodes(s: Any, candidates: Any) -> Any:
    tokRe: Any = _RE_19.fresh()
    for m in tokRe.match_all(s):
        if m.start() is None:
            continue
        t: Any = m[0]
        if (len(t) < 3) or (len(t) > SPAN):
            continue
        if isWordAt(s, m.start() - 1) or isWordAt(s, m.start() + len(t)):
            continue
        digits: Any = 0
        letters: Any = 0
        for k in range(len(t)):
            cc: Any = js.cc(t, k)
            if (cc >= 48) and (cc <= 57):
                digits += 1
            elif cc != 95:
                letters += 1
        if (digits < 2) or (letters < 1):
            continue
        if _RE_20.test(t):
            continue
        if _RE_21.test(t):
            continue
        if multiplierAt(s, m.start() + 1, len(t) - 1):
            continue
        candidates.append(js.Obj(text=t, type="identifier", start=m.start(), end=m.start() + len(t)))
    # HARDENING(R-H3): "ORD-5000", "INV-1001", "INC-2291": one id, compared as
    # text (the number scanner no longer reads the digits as a standalone 5000).
    for m in _RE_22.match_all(s):
        candidates.append(js.Obj(text=m[0], type="identifier", start=m.start(), end=m.start() + len(m[0])))


def scanIdentifiers(s: Any) -> Any:
    candidates: Any = []
    def push(re: Any) -> Any:
        for m in re.match_all(s):
            if m.start() is None:
                continue
            # HARDENING(F14): "e.g." / "i.e." / "U.S." are abbreviations, not
            # dotted identifiers.
            if DOTTED_WORDS.test(m[0]):
                continue
            candidates.append(js.Obj(text=m[0], type="identifier", start=m.start(), end=m.start() + len(m[0])))
    # Brace interpolation: ${...} or {ident} or {ident.path}
    push(js.re("\\$\\{[^}]{1," + js.s(SPAN) + "}\\}|\\{[a-zA-Z_$][\\w$.]{0," + js.s(SPAN) + "}\\}", "g"))
    # Dotted access (optionally with a call): foo.bar, foo.bar.baz(args)
    push(js.re(ID_START + "(?:\\.[a-zA-Z_$][\\w$]{0," + js.s(SPAN) + "})+(?:\\([^)]{0," + js.s(SPAN) + "}\\))?", "g"))
    # Generic syntax: Map<K, V>, Array<int>
    push(js.re("(?<![\\w$])[A-Z][a-zA-Z0-9_$]{0," + js.s(SPAN) + "}<[^<>]{1," + js.s(SPAN) + "}>", "g"))
    # Bracketed access: arr[0], dict["k"], users[i].email
    push(js.re(ID_START + "(?:\\[[^\\]]{1," + js.s(SPAN) + "}\\])+(?:\\.[a-zA-Z_$][\\w$]{0," + js.s(SPAN) + "})*", "g"))
    # Slash-paths: src/lib/util.ts, /api/v1/users, ./relative/path.py
    scanPaths(s, candidates)
    # Function call: foo(args)
    push(js.re(ID_START + "\\([^)]{0," + js.s(SPAN) + "}\\)", "g"))
    # snake_case
    push(_RE_23.fresh())
    # camelCase / PascalCase with at least one internal upper→lower transition
    push(_RE_24.fresh())
    scanCodes(s, candidates)
    # version tags: v2.3.1
    push(_RE_25.fresh())
    return [c for c in candidates if (c.end - c.start) >= 2]


def monthIndex(name: Any) -> Any:
    p: Any = name.lower()[0:3]
    return js.index_of(MONTH_PREFIXES, p) + 1


def validMD(m: Any, d: Any) -> Any:
    return (((m >= 1) and (m <= 12)) and (d >= 1)) and (d <= 31)


def fullYear(y: Any) -> Any:
    if len(y) == 4:
        return js.parse_int(y, 10)
    if len(y) == 2:
        n: Any = js.parse_int(y, 10)
        return (1900 + n) if n >= 70 else (2000 + n)
    return js.NaN


# HARDENING(F11): every calendar date gets canonical keys ({y, m, d}; y null
# when the text has no year) so that "3/4/2026", "March 4, 2026",
# "4 March 2026", "March 4th, 2026" and "2026-03-04" compare equal whichever
# side wrote which. The same scanner runs over the output and the context.
# `ci` makes month names / fiscal forms case-insensitive (the lenient context
# view is lowercased).
def scanDates(s: Any, ci: Any = None) -> Any:
    if ci is None:
        ci = False
    out: Any = []
    flags: Any = "gi" if ci else "g"
    def add(m: Any, keys: Any) -> Any:
        out.append(js.Obj(text=m[0], type="date", start=m.start(), end=m.start() + len(m[0]), keys=keys))
    for m in _RE_26.match_all(s):
        # HARDENING(L4-2): '2026-03-09T11:42' is that date too ('9T' is not a word boundary)
        mo: Any = js.parse_int(m[2], 10)
        d: Any = js.parse_int(m[3], 10)
        add(m, [js.Obj(y=js.parse_int(m[1], 10), m=mo, d=d)] if validMD(mo, d) else [])
    for m in js.re("\\b\\d{4}-Q[1-4]\\b", flags).match_all(s):
        add(m, [])
    for m in js.re("\\bQ[1-4](?:\\s{1,4}\\d{4})?\\b", flags).match_all(s):
        add(m, [])
    for m in js.re("\\bFY\\d{2,4}\\b", flags).match_all(s):
        add(m, [])
    # Month D[st|nd|rd|th][,] [YYYY]
    mdy: Any = js.re("\\b(" + MONTH_SRC + ")\\s{1,4}(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s{1,4}(\\d{4}))?\\b", "gi")
    for m in mdy.match_all(s):
        mo = monthIndex(m[1])
        d = js.parse_int(m[2], 10)
        add(m, [js.Obj(y=js.parse_int(m[3], 10) if m[3] is not None else None, m=mo, d=d)] if validMD(mo, d) else [])
    # D[st|nd|rd|th] [of] Month[,] [YYYY]   (day-first locales)
    dmy: Any = js.re("\\b(\\d{1,2})(?:st|nd|rd|th)?\\s{1,4}(?:of\\s{1,4})?(" + MONTH_SRC + ")(?:,?\\s{1,4}(\\d{4}))?\\b", "gi")
    for m in dmy.match_all(s):
        # in cased text the month must be capitalised ("these 3 may fail" is not May 3)
        if (not ci) and (not isUpperU(js.ch(m[2], 0))):
            continue
        mo = monthIndex(m[2])
        d = js.parse_int(m[1], 10)
        add(m, [js.Obj(y=js.parse_int(m[3], 10) if m[3] is not None else None, m=mo, d=d)] if validMD(mo, d) else [])
    # a/b/yy[yy] and a.b.yyyy — both month-first and day-first readings are kept
    for m in _RE_27.match_all(s):
        if (m[2] == ".") and (len(m[4]) != 4):
            continue
        a: Any = js.parse_int(m[1], 10)
        b: Any = js.parse_int(m[3], 10)
        y: Any = fullYear(m[4])
        keys: Any = []
        # HARDENING(R-M3): each reading is tagged so `dateOrder` can pick one.
        if a == b:
            keys.append(js.Obj(y=y, m=a, d=b))
        else:
            if validMD(a, b):
                keys.append(js.Obj(y=y, m=a, d=b, order="mdy"))
            if validMD(b, a):
                keys.append(js.Obj(y=y, m=b, d=a, order="dmy"))
        add(m, keys)
    for m in _RE_28.match_all(s):
        add(m, [])
    return out


def suffixExp(c: Any) -> Any:
    _s1 = c.lower()
    if _s1 == "k":
        return 3
    elif _s1 == "m":
        return 6
    elif _s1 == "b":
        return 9
    elif _s1 == "t":
        return 12
    else:
        return 0


# Exact decimal canonical form of  <int>.<frac> × 10^exp  — string arithmetic
# only, so 23-digit ids never collapse through floating point.
def canonKey(neg: Any, int_: Any, frac: Any, exp: Any) -> Any:
    hadScale: Any = (frac != "") or (exp > 0)
    digits: Any = int_ + frac
    point: Any = len(int_) + exp
    i: Any = None
    f: Any = None
    if point >= len(digits):
        i = digits + ("0" * (point - len(digits)))
        f = ""
    else:
        i = digits[0:point]
        f = digits[point:]
    f = _RE_29.replace(f, "")
    # leading zeros are significant for plain integers ("02134" is not "2134")
    if hadScale:
        i = _RE_30.replace(i, "")
    return (("-" if neg else "") + i) + (("." + f) if f != "" else "")


def wordAt(s: Any, i: Any) -> Any:
    LETTERS_AT.lastIndex = i
    m: Any = LETTERS_AT.exec(s)
    if m is None:
        return ""
    return "" if isWordAt(s, i + len(m[0])) else m[0]


# HARDENING(F02/F09/F16/F24): single-pass number tokenizer shared by the output
# extractor and the context index. It replaces five independent regexes:
#   - the currency regex `\d{1,3}(?:,\d{3})*` truncated "$5000" to "$500"
#     (so a refund of $5000 was grounded by a "$500" limit);
#   - percent/unit/plain regexes restarted inside every digit run (quadratic);
#   - "4.2 million" lost its multiplier ("$4.2 billion" grounded by "$4.2M").
# Each token carries a canonical decimal `key` so lookups compare VALUES:
# "$4.2M" == "4,200,000" == "4.2 million"; "1200" == "$1,200.00".
# `forIndex`: scanning a context view — keep every token (no unit capture, no
# lone-0/1 or list-marker skipping) so the value index is complete.
def scanNumberTokens(s: Any, forIndex: Any) -> Any:
    out: Any = []
    # HARDENING(R-H3): phone-number and ISO-date shapes are not standalone
    # numbers ("$555" was grounded by "555-0100", "$2,026" by "2026-03-04").
    phones: Any = spansOf(s, PHONE_RE)
    isoDates: Any = spansOf(s, ISO_DATE_RE)
    pi: Any = 0
    di: Any = 0
    lastPhone: Any = -1
    headRe: Any = _RE_31.fresh()
    m: Any = None
    while ((m := headRe.exec(s)) is not None):
        start0: Any = m.start()
        # a digit run glued to a preceding letter/underscore is part of a word or
        # code ("abc123", "v2") — scanCodes handles those.
        # HARDENING(R4-5): ... except a multiplier "x4" ("OOMKilled x4" is "4
        # times"; "4x" and "\u{00D7}4" already read as 4).
        if isWordAt(s, start0 - 1) and (not multiplierAt(s, start0, len(m[0]))):
            # also skip its dotted tail so "v2.3.1" does not yield a stray "3.1"
            e: Any = start0 + len(m[0])
            while (js.ch(s, e) == ".") and isDigit(s, e + 1):
                e += 1
                while isDigit(s, e):
                    e += 1
            headRe.lastIndex = e
            continue
        # HARDENING(R-H3): digits glued to "LETTERS-" are an id ("ORD-5000",
        # "INV-1001"), not the number 5000 — scanCodes emits the whole id.
        # HARDENING(R3-4): ... except a clock range "9am-5pm".
        if ((js.ch(s, start0 - 1) == "-") and isLetterAt(s, start0 - 2)) and (not AMPM_DASH_RE.test(s[max(0, start0 - 6):start0])):
            headRe.lastIndex = start0 + len(m[0])
            continue
        while (pi < len(phones)) and (phones[pi][1] <= start0):
            pi += 1
        if (pi < len(phones)) and (phones[pi][0] <= start0):
            ph: Any = phones[pi]
            headRe.lastIndex = max(headRe.lastIndex, ph[1])
            if (not forIndex) and (lastPhone != pi):
                lastPhone = pi
                # an exact-text entity (key null, like a version or an IP)
                # HARDENING(R3-5): ... compared by its canonical digits
                text: Any = s[ph[0]:ph[1]]
                pc: Any = phoneCanon(text)
                out.append(js.Obj(text=text, type="number", start=ph[0], end=ph[1], key=None, percent=False, unit=False, phone=pc.national, phoneCc=pc.cc))
            continue
        while (di < len(isoDates)) and (isoDates[di][1] <= start0):
            di += 1
        inIso: Any = (di < len(isoDates)) and (isoDates[di][0] <= start0)
        # Thousands groups are attached by hand, one ",ddd" at a time and only
        # while well-formed, so "$5000" stays 5000, "1,234,567" is one number and
        # a malformed "1,2345" / "2019,2020" is never glued together. (A greedy
        # `[\d,]*` here re-scanned comma runs from every group: quadratic.)
        raw: Any = m[0]
        # HARDENING(R4-2): a date followed by a comma is a cell boundary, not a
        # thousands group: "2026-09-28,412" / "9/28/26,412" (CSV rows) read the
        # day as "28,412" and swallowed the cell value 412.
        dateTail: Any = inIso or ((js.ch(s, start0 - 1) == "/") and isDigit(s, start0 - 2))
        if (len(raw) <= 3) and (not dateTail):
            e = start0 + len(raw)
            while ((((js.ch(s, e) == ",") and isDigit(s, e + 1)) and isDigit(s, e + 2)) and isDigit(s, e + 3)) and (not isDigit(s, e + 4)):
                e += 4
            raw = s[start0:e]
        end: Any = start0 + len(raw)
        int_: Any = _RE_32.replace(raw, "")
        if inIso:
            # HARDENING(R-H3): only the year of an ISO date is indexed, and only as
            # a bare year (see `iso`); month / day parts are not numbers.
            headRe.lastIndex = end
            if forIndex and (start0 == isoDates[di][0]):
                out.append(js.Obj(text=raw, type="number", start=start0, end=end, key=canonKey(False, int_, "", 0), percent=False, unit=False, iso=True))
            continue
        frac: Any = ""
        exact: Any = False
        if (js.ch(s, end) == ".") and isDigit(s, end + 1):
            e = end + 1
            while isDigit(s, e):
                e += 1
            frac = s[end + 1:e]
            end = e
            while (js.ch(s, end) == ".") and isDigit(s, end + 1):
                exact = True
                end += 1
                while isDigit(s, end):
                    end += 1
        headRe.lastIndex = end
        # sign: only when the '-' / '+' is not itself glued to a word ("10-20")
        start: Any = start0
        neg: Any = False
        cur: Any = ""
        # HARDENING(R3-11): "C$4,200" is CAD, not USD: the letters glued before a
        # "$" name the dollar (C/CA, A/AU, NZ, HK, S, MX, R, US).
        def dollarPrefix() -> Any:
            nonlocal cur
            nonlocal start
            if js.ch(s, start) != "$":
                return
            for n in [2, 1]:
                p: Any = s[start - n:start]
                if ((len(p) != n) or (not _RE_33.test(p))) or isWordAt(s, (start - n) - 1):
                    continue
                code: Any = js.get(DOLLAR_PREFIX, p.upper())
                if code is not None:
                    cur = code
                    start -= n
                    return
        def stepCurrency() -> Any:
            nonlocal cur
            nonlocal start
            if (start > 0) and (js.ch(s, start - 1) in CURRENCY):
                cur = js.nv(js.get(CURRENCY_CODE, js.ch(s, start - 1)), "")
                start -= 1
                dollarPrefix()
            elif ((start > 1) and (js.ch(s, start - 1) == " ")) and (js.ch(s, start - 2) in CURRENCY):
                cur = js.nv(js.get(CURRENCY_CODE, js.ch(s, start - 2)), "")
                start -= 2
                dollarPrefix()
            else:
                # HARDENING(R-H3): ISO code before the amount: "USD 4,200", "EUR 1234.56"
                code: Any = codeBefore(s, start)
                if code != "":
                    cur = js.get(CURRENCY_CODE, code.lower())
                    start -= len(code) + 1
        stepCurrency()
        if (((start > 0) and ((js.ch(s, start - 1) == "-") or (js.ch(s, start - 1) == "+"))) and (not isWordAt(s, start - 2))) and (js.ch(s, start - 2) != ")"):
            neg = js.ch(s, start - 1) == "-"
            start -= 1
            if cur == "":
                stepCurrency()
        exp: Any = 0
        percent: Any = False
        mu: Any = ""
        if not exact:
            c: Any = js.ch(s, end)
            if c == "%":
                percent = True
                end += 1
            elif (suffixExp(c) > 0) and (not isWordAt(s, end + 1)):
                exp = suffixExp(c)
                end += 1
            elif (c in CURRENCY) and (c != ""):
                cur = js.nv(js.get(CURRENCY_CODE, c), "")
                end += 1
            elif c == " ":
                w: Any = wordAt(s, end + 1).lower()
                if (w != "") and (w in MULT_WORDS):
                    exp = MULT_WORDS.get(w)
                    end += 1 + len(w)
                elif w in PERCENT_WORDS:
                    percent = True
                    end += 1 + len(w)
                elif ((cur == "") and (js.get(CURRENCY_CODE, w) is not None)) and (len(w) == 3):
                    cur = js.get(CURRENCY_CODE, w)
                    end += 1 + len(w)
                elif cur == "":
                    # HARDENING(R3-7): spelled currency: "4,200 euros", "500 shekels",
                    # "80 pounds sterling", "4,200 Canadian dollars".
                    cw: Any = currencyWordAt(s, end + 1)
                    if cw is not None:
                        cur = cw.code
                        end = cw.end
            # HARDENING(R-M2): a measurement unit is part of the value ("5 mg" is
            # not "5 g"; "500mg" is not "500mcg"; "25 basis points" is not "25%").
            if ((not percent) and (cur == "")) and (exp == 0):
                u: Any = measureUnitAt(s, end)
                if u is not None:
                    mu = u.unit
                    end = u.end
        # Lone 0 / 1 are too noisy (kept when they carry a currency, %, or unit).
        lone: Any = ((not exact) and (frac == "")) and ((int_ == "0") or (int_ == "1"))
        decorated: Any = (((cur != "") or percent) or (exp > 0)) or (mu != "")
        # Unit word: "47 customers", "3 days". Captured into the span for display
        # only — the lookup compares the value. Function words are not units
        # ("47 and", "3.5 today" used to be extracted as such).
        unit: Any = False
        if ((((not exact) and (not forIndex)) and (not percent)) and (exp == 0)) and (mu == ""):
            u = end
            while ((u < len(s)) and ((u - end) < 4)) and _RE_10.test(js.ch(s, u)):
                u += 1
            if u > end:
                w = wordAt(s, u)
                lw: Any = w.lower()
                if (((((len(w) >= 2) and (not (lw in DEFAULT_STOPWORDS))) and (not (lw in FUNCTION_WORDS))) and (not (lw in NOT_UNITS))) and (not isUncasedStop(w))) and (js.get(CURRENCY_CODE, lw) is None):
                    unit = True
                    end = u + len(w)
        # Dropped after range marking: a lone "1" in "1-2 days" is a range end.
        drop: Any = (not forIndex) and (((lone and (not decorated)) and (not unit)) or ((((not decorated) and (not unit)) and (frac == "")) and isListMarker(s, start0, start0 + len(raw))))
        key: Any = None if exact else canonKey(neg, int_, frac, exp)
        tok: Any = js.Obj(text=s[start:end], type="number", start=start, end=end, key=key, percent=percent, unit=unit)
        if cur != "":
            tok.cur = cur
        if mu != "":
            tok.mu = mu
        if drop:
            tok.drop = True
        # HARDENING(R3-4): "up to 5", "at least 18", "the maximum group size is
        # 12": a lone number carrying a bound word may match that end of a range.
        if ((not forIndex) and (not exact)) and (not percent):
            before: Any = s[max(0, start - 48):start]
            if BOUND_HI_RE.test(before):
                tok.bound = "hi"
            elif BOUND_LO_RE.test(before):
                tok.bound = "lo"
            if ((((not forIndex) and (frac == "")) and (not decorated)) and (not neg)) and ID_NOUN_RE.test(before):
                tok.idTail = True
        out.append(tok)
    markRanges(s, out)
    # HARDENING(R4-2): a year-month table cell ("| 2026-01 | 61.20 |") also
    # indexes its year, like an ISO date ("Average order value, 2026").
    if forIndex:
        for a, b, *_ in spansOf(s, YEAR_MONTH_RE):
            y: Any = s[a:a + 4]
            out.append(js.Obj(text=y, type="number", start=a, end=b, key=canonKey(False, y, "", 0), percent=False, unit=False, iso=True))
    return ([t for t in out if (t.drop is not True) or (t.range is not None)] if any((t.drop is True) for t in out) else out)


# HARDENING(R-M2): "10-20", "10–20", "7 to 12": both ends carry the range, and
# a range end only matches the same range ("20 days" is not "10-20 days").
def markRanges(s: Any, toks: Any) -> Any:
    i: Any = 0
    while (i + 1) < len(toks):
        a: Any = toks[i]
        b: Any = toks[i + 1]
        if (((a.key is None) or (b.key is None)) or (a.key is None)) or (b.key is None):
            i += 1
            continue
        if (js.ch(s, a.start - 1) == ":") or (js.ch(s, b.end) == ":"):
            i += 1
            continue
        if a.end > b.start:
            i += 1
            continue
        between: Any = s[a.end:b.start]
        bKey: Any = b.key
        if (_RE_34.test(between) and (js.ch(b.text, 0) == "-")) and bKey.startswith("-"):
            # "10 - 20": the hyphen was read as b's sign
            between = " - "
            bKey = bKey[1:]
        # HARDENING(R3-4): "between 5 and 10" is the range 5-10.
        if (not RANGE_SEP_RE.test(between)) and (not (AND_SEP_RE.test(between) and BETWEEN_RE.test(s[max(0, a.start - 12):a.start]))):
            i += 1
            continue
        range_: Any = a.key + ".." + bKey
        a.range = range_
        b.range = range_
        if bKey != b.key:
            b.key = bKey
        i += 1
        i += 1


# HARDENING(R3-5): a phone number as digits: the national part and the
# country code ('' when not written). "(212) 555-0100", "212.555.0100" and
# "+1-212-555-0100" all have the national part 2125550100.
def phoneCanon(text: Any) -> Any:
    m: Any = _RE_35.exec(text)
    cc: Any = m[1] if m is not None else ""
    national: Any = _RE_36.replace(text[len(m[0]):] if m is not None else text, "")
    return js.Obj(national=national, cc=cc)


# HARDENING(R3-5/R3-12): phone numbers in a context view, for the phone index.
def scanPhones(s: Any) -> Any:
    return [js.merge([js.Obj(start=a, end=b), phoneCanon(s[a:b])]) for (a, b, *_) in spansOf(s, PHONE_RE)]


def scanIds(s: Any) -> Any:
    out: Any = []
    if not _RE_37.test(s):
        return out
    for m in ID_SCAN_RE.match_all(s):
        out.append(js.Obj(start=m.start(), end=m.start() + len(m[0]), text=m[0], digits=m[1]))
    return out


def spansOf(s: Any, re: Any) -> Any:
    out: Any = []
    if not _RE_37.test(s):
        return out
    for m in re.match_all(s):
        out.append([m.start(), m.start() + len(m[0])])
    return out


def isLetterAt(s: Any, i: Any) -> Any:
    if i < 0:
        return False
    cc: Any = js.cc(s, i)
    if cc < 128:
        return ((cc >= 65) and (cc <= 90)) or ((cc >= 97) and (cc <= 122))
    return _RE_38.test(js.ch(s, i))


def currencyWordAt(s: Any, i: Any) -> Any:
    WORD2_AT.lastIndex = i
    m: Any = WORD2_AT.exec(s)
    if m is None:
        return None
    w1: Any = m[1].lower()
    w2: Any = None if m[2] is None else m[2].lower()
    e1: Any = i + len(m[1])
    if isWordAt(s, e1):
        return None
    if (((w1 == "pound") or (w1 == "pounds")) and (w2 == "sterling")) and (not isWordAt(s, i + len(m[0]))):
        return js.Obj(code="GBP", end=i + len(m[0]))
    if ((w1 in DOLLAR_NATION) and ((w2 == "dollar") or (w2 == "dollars"))) and (not isWordAt(s, i + len(m[0]))):
        return js.Obj(code=DOLLAR_NATION.get(w1), end=i + len(m[0]))
    code: Any = CURRENCY_WORDS.get(w1)
    return js.Obj(code=code, end=e1) if code is not None else None


def codeBefore(s: Any, start: Any) -> Any:
    if (start < 4) or (js.ch(s, start - 1) != " "):
        return ""
    w: Any = s[start - 4:start - 1]
    if (not _RE_39.test(w)) or isWordAt(s, start - 5):
        return ""
    return w if js.get(CURRENCY_CODE, w.lower()) is not None else ""


def measureUnitAt(s: Any, end: Any) -> Any:
    u: Any = end
    while ((u < len(s)) and ((u - end) < 2)) and ((js.ch(s, u) == " ") or (js.ch(s, u) == "\t")):
        u += 1
    glued: Any = u == end
    # degrees: "20°C", "20 °F"
    if ((js.ch(s, u) == "\u00b0") and _RE_40.test(js.ch(s, u + 1))) and (not isWordAt(s, u + 2)):
        return js.Obj(unit="\u00b0" + js.ch(s, u + 1).lower(), end=u + 2)
    UNIT_WORD_AT.lastIndex = u
    m: Any = UNIT_WORD_AT.exec(s)
    if (m is None) or isWordAt(s, u + len(m[0])):
        return None
    w: Any = m[0].lower()
    if w == "basis":
        rest: Any = _RE_41.exec(s[u + 5:u + 16])
        return js.Obj(unit="bps", end=(u + 5) + len(rest[0])) if rest is not None else None
    unit: Any = MEASURE_UNITS.get(w)
    if unit is None:
        return None
    if (w in GLUED_ONLY) and (not glued):
        return None
    # a one-letter spaced unit must not start a sentence-like word sequence
    # ("5 s" yes; "5 m." yes) — guaranteed by the boundary test above
    return js.Obj(unit=unit, end=u + len(m[0]))


def scanNumberWords(s: Any) -> Any:
    out: Any = []
    for m in NUM_WORDS_RE.match_all(s):
        words: Any = [w for w in _RE_42.split(m[0].lower()) if w != "and"]
        total: Any = 0
        cur: Any = 0
        weighty: Any = False
        ok: Any = True
        for w in words:
            if w in NUM_UNITS:
                v: Any = NUM_UNITS.get(w)
                if v >= 13:
                    weighty = True
                # "nineteen ninety-nine" / "twenty twenty" are years or lists, not
                # one cardinal — refuse rather than guess a value.
                if ((cur % 100) != 0) if v >= 10 else (((cur % 10) != 0) or ((cur % 100) == 10)):
                    ok = False
                cur += v
            elif w in NUM_TENS:
                weighty = True
                if (cur % 100) != 0:
                    ok = False
                cur += NUM_TENS.get(w)
            elif w == "hundred":
                weighty = True
                cur = (1 if cur == 0 else cur) * 100
            elif w in NUM_SCALES:
                weighty = True
                total += (1 if cur == 0 else cur) * NUM_SCALES.get(w)
                cur = 0
            else:
                ok = False
        if (not ok) or (not weighty):
            continue
        value: Any = total + cur
        if not js.is_safe_int(value):
            continue
        out.append(js.Obj(text=m[0], type="number", start=m.start(), end=m.start() + len(m[0]), key=js.s(value), percent=False, words=True))
    return out


# HARDENING(R4-5): "x4" / "X12" standing alone (not "0x4F", "x86", "x64",
# "abc4", "x4.2", "x4b") is the multiplier 4 / 12.
def multiplierAt(s: Any, start: Any, len_: Any) -> Any:
    c: Any = js.ch(s, start - 1)
    if (((c != "x") and (c != "X")) or isWordAt(s, start - 2)) or (len_ > 4):
        return False
    for k in range(start, start + len_):
        if not isDigit(s, k):
            return False
    digits: Any = s[start:start + len_]
    if ((digits == "86") or (digits == "64")) or (digits == "32"):
        return False
    e: Any = start + len_
    return (not isWordAt(s, e)) and (not ((js.ch(s, e) == ".") and isDigit(s, e + 1)))


def isDigit(s: Any, i: Any) -> Any:
    cc: Any = js.cc(s, i)
    return (cc >= 48) and (cc <= 57)


def isListMarker(s: Any, start: Any, end: Any) -> Any:
    c: Any = js.ch(s, end)
    if (c != ".") and (c != ")"):
        return False
    after: Any = js.ch(s, end + 1)
    if (after != " ") and (after != "\t"):
        return False
    j: Any = start - 1
    while ((j >= 0) and ((js.ch(s, j) == " ") or (js.ch(s, j) == "\t"))) and ((start - j) < 12):
        j -= 1
    return (j < 0) or (js.ch(s, j) == "\n")


def scanNumbers(s: Any) -> Any:
    out: Any = scanNumberTokens(s, False)
    if _RE_43.test(s):
        for t in scanNumberWords(s):
            out.append(t)
    return out


def isUncasedNonName(w0: Any) -> Any:
    w: Any = _RE_45.replace(_RE_44.replace(w0, "\""), "'")
    if (w in UNCASED_VERBS) or isUncasedStop(w):
        return True
    c: Any = js.ch(w, 0)
    return ((len(w) > 3) and (((c == "\u05d5") or (c == "\u0648")) or (c == "\u0641"))) and (w[1:] in UNCASED_VERBS)


# stopword test that also sees through a one-letter Hebrew/Arabic prefix ("וגם")
def isUncasedStop(w: Any) -> Any:
    if w in UNCASED_STOPWORDS:
        return True
    # only the conjunction / relative prefixes, so "כהן" is not read as כ + "הן"
    c: Any = js.ch(w, 0)
    return ((len(w) > 2) and (((c == "\u05d5") or (c == "\u05e9")) or (c == "\u0648"))) and (w[1:] in UNCASED_STOPWORDS)


def isSpacedUncased(cc: Any) -> Any:
    # Hebrew and Arabic letters: caseless scripts that DO separate words with
    # spaces, so a word-level heuristic is meaningful.
    return (((cc >= 0x05d0) and (cc <= 0x05ea)) or ((cc >= 0x0620) and (cc <= 0x064a))) or ((cc >= 0x0671) and (cc <= 0x06d3))


def isSentenceStart(s: Any, idx: Any) -> Any:
    # HARDENING(F04): besides . ! ? a sentence (or a heading / list item) also
    # starts after a newline, a colon, a bullet or an opening quote/bracket.
    j: Any = idx - 1
    for hops in range(6):
        while (j >= 0) and ((js.ch(s, j) == " ") or (js.ch(s, j) == "\t")):
            j -= 1
        if j < 0:
            return True
        prev: Any = js.ch(s, j)
        if (prev == ".") and TITLE_BEFORE_DOT.test(s[max(0, j - 5):j]):
            return False
        if ((((((prev == "\n") or (prev == "\r")) or (prev == ".")) or (prev == "!")) or (prev == "?")) or (prev == ":")) or (prev == "\u2026"):
            return True
        if prev in "\"'\u201c\u2018(*_#>-\u2013\u2014\u2022\u00b7[":
            j -= 1
            continue
        return False
    return False


# HARDENING(F03/F04/F13/F16): proper-noun scan rewritten as one linear pass
# over Unicode word tokens.
#   - \p{Lu}\p{Ll} instead of [A-Z][a-z]: "José García", "Иван Петров",
#     "Łódź" are whole names now (the ASCII regex produced "Jos" / "Garc").
#   - A multi-word name at sentence start is extracted when prose follows it
#     ("John Smith approved the wire."); title-case headings are not.
#   - A single capitalised word is extracted when it occurs mid-sentence even
#     once ("approved by Henderson"), or ≥ 2 times anywhere (original rule).
#   - Sentence-initial function words are filtered (FUNCTION_WORDS).
#   - Hebrew/Arabic: honorific-introduced names and non-stopword words that
#     occur ≥ 2 times. Scripts without word spacing (CJK, Thai) are not
#     extracted; the classifier reports them as `unverifiable_script`.
def scanProperNouns(s: Any, stopwords: Any, functionWords: Any) -> Any:
    out: Any = []
    def isStop(w: Any) -> Any:
        l: Any = _RE_46.replace(w.lower(), "'")
        return (l in stopwords) or (l in functionWords)
    # tokens: letters/marks/digits, with inner apostrophes or Hebrew gershayim
    tokRe: Any = _RE_47.fresh()
    toks: Any = []
    for m in tokRe.match_all(s):
        text: Any = m[0]
        start: Any = m.start()
        # English possessive is not part of the name
        poss: Any = _RE_48.exec(text)
        if poss is not None:
            text = text[0:-2]
        elif text.endswith("'") and (not isSpacedUncased(js.cc(text, 0))):
            text = text[0:-1]
        if ("\"" in text) and (not isSpacedUncased(js.cc(text, 0))):
            text = text[0:text.find("\"")]
        if text == "":
            continue
        cp: Any = js.cp(text, 0)
        first: Any = js.from_code(cp)
        kind: Any = "other"
        if ((isUpperU(first) and (len(text) <= 64)) and (not _RE_49.test(text))) and hasLower(text):
            kind = "cap"
        elif isSpacedUncased(cp) and (not _RE_49.test(text)):
            kind = "uncased"
        tok: Any = js.Obj(text=text, start=start, end=start + len(text), kind=kind)
        if poss is not None:
            tok.poss = True
        toks.append(tok)
    singles: Any = {}
    def noteSingle(t: Any, mid: Any) -> Any:
        if (len([*t.text]) < 3) or isStop(t.text):
            return
        e: Any = singles.get(t.text)
        if e is None:
            e = js.Obj(hits=[], mid=False)
            singles[t.text] = e
        e.hits.append(t)
        if mid:
            e.mid = True
    i: Any = 0
    while i < len(toks):
        if toks[i].kind != "cap":
            i += 1
            continue
        # maximal run of capitalised tokens separated by spaces/tabs or one hyphen
        j: Any = i
        while (((j + 1) < len(toks)) and (toks[j + 1].kind == "cap")) and isNameGap(s, toks[j].end, toks[j + 1].start):
            j += 1
        a: Any = i
        atStart: Any = isSentenceStart(s, toks[i].start)
        if atStart:
            # "However Bob said" → the leading function word is not part of a name
            while (a <= j) and isStop(toks[a].text):
                a += 1
        count: Any = (j - a) + 1
        if count >= 2:
            run: Any = toks[a:j + 1]
            allStop: Any = all((t.text.lower() in stopwords) for t in run)
            # At sentence start, require prose to continue after the span so that
            # title-case headings ("Task Complete.", "Next Steps:") are not names.
            # HARDENING(R-F04): a mid-sentence title-case span containing a
            # CamelCase brand word ("the GitHub Actions workflow", "a PowerShell
            # Core script") is a product name, not a person or organisation claim:
            # not extracted. (Chosen over per-word grounding, which could not
            # clear "GitHub Actions" against ".github/workflows/ci.yml".)
            # HARDENING(R3-3): ... but a span after a person cue is never dropped
            # ("approved by JoAnn Torres", "by Michael TorresGroup"), and otherwise
            # only the CamelCase token is dropped: the rest is scanned on its own.
            product: Any = (((not atStart) and (not personCue(s, toks, a))) and any(isCamelBrand(t.text) for t in run))
            ok: Any = ((not allStop) and (not product)) and ((not atStart) or proseFollows(s, toks[j].end))
            if product:
                k: Any = 0
                while k < len(run):
                    if isCamelBrand(run[k].text):
                        k += 1
                        continue
                    e: Any = k
                    while ((e + 1) < len(run)) and (not isCamelBrand(run[e + 1].text)):
                        e += 1
                    if e > k:
                        start = run[k].start
                        end: Any = run[e].end
                        out.append(js.Obj(text=s[start:end], type="proper_noun", start=start, end=end))
                    else:
                        noteSingle(run[k], singleCue(s, toks, a + k))
                    k = e + 1
            elif ok:
                start = toks[a].start
                end = toks[j].end
                # `initial`: the first word may be an ordinary sentence opener
                # ("Yesterday Alice called") — the classifier also tries the span
                # without it before declaring the name unfound.
                out.append(js.Obj(text=s[start:end], type="proper_noun", start=start, end=end, initial=atStart and (a == i)))
            elif not allStop:
                for t in run:
                    noteSingle(t, False)
        elif count == 1:
            # HARDENING(R-F04): one capitalised word seen once counts as a name only
            # after a person cue ("approved by Henderson", "with Patel", "Dr. Chen")
            # or as a possessive ("Henderson's"). "In Python", "the Docker build",
            # "in Excel", "use PowerShell" are not names. Repeats (>= 2) still are.
            noteSingle(toks[a], ((toks[a].poss is True) or personCue(s, toks, a)) or singleCue(s, toks, a, atStart))
        i = j
        i += 1
    for text, e, *_ in singles.items():
        if (not e.mid) and (len(e.hits) < 2):
            continue
        for h in e.hits:
            out.append(js.Obj(text=text, type="proper_noun", start=h.start, end=h.end))
    # Caseless, space-delimited scripts (Hebrew, Arabic).
    seen: Any = {}
    i = 0
    while i < len(toks):
        t = toks[i]
        if t.kind != "uncased":
            i += 1
            continue
        if _RE_45.replace(_RE_44.replace(t.text, "\""), "'") in HONORIFICS:
            j = i
            while (((((j + 1) < len(toks)) and ((j - i) < 2)) and (toks[j + 1].kind == "uncased")) and isNameGap(s, toks[j].end, toks[j + 1].start)) and (not isUncasedNonName(toks[j + 1].text)):
                j += 1
            # HARDENING(R3-1): round 2 cut "הרב משה לוי ימסור" to the first word
            # whenever the pair neither recurred nor ended the clause, and grounded
            # the bare first name ("משה") against "הרב משה כהן": a wrong surname
            # passed. The second word is now dropped only when it is on a closed
            # verb list ("הרב כהן יתקיים", "الشيخ أحمد قال"). A one-word name is
            # marked `nameEnd`: the context name must end there too.
            if j > i:
                start = toks[i + 1].start
                end = toks[j].end
                e = js.Obj(text=s[start:end], type="proper_noun", start=start, end=end)
                if j == (i + 1):
                    e.nameEnd = True
                out.append(e)
                i = j
                i += 1
                continue
        # HARDENING(R3-1): a closed-list verb repeated twice is not a name either
        if ((len([*t.text]) < 3) or isUncasedNonName(t.text)) or (t.text in HONORIFICS):
            i += 1
            continue
        list_: Any = js.nv(seen.get(t.text), [])
        list_.append(t)
        seen[t.text] = list_
        i += 1
    for text, hits, *_ in seen.items():
        if len(hits) < 2:
            continue
        for h in hits:
            out.append(js.Obj(text=text, type="proper_noun", start=h.start, end=h.end))
    return out


def personCue(s: Any, toks: Any, a: Any) -> Any:
    t: Any = toks[a]
    if HONORIFIC_BEFORE.test(s[max(0, t.start - 14):t.start]):
        return True
    if a == 0:
        return False
    prev: Any = js.at(toks, a - 1)
    if not _RE_50.test(s[prev.end:t.start]):
        return False
    return prev.text.lower() in PERSON_CUES


def singleCue(s: Any, toks: Any, a: Any, atStart: Any = None) -> Any:
    if atStart is None:
        atStart = False
    t: Any = toks[a]
    next_: Any = js.at(toks, a + 1)
    if (((not atStart) and (next_ is not None)) and _RE_50.test(s[t.end:next_.start])) and (next_.text.lower() in TRAILING_CUES):
        return True
    return (signoffBefore(s, t.start) or tableCell(s, t.start, t.end)) or labelLine(s, t.start, t.end)


def lineStart(s: Any, i: Any) -> Any:
    k: Any = i
    while ((k > 0) and ((i - k) < SPAN)) and (js.ch(s, k - 1) != "\n"):
        k -= 1
    return k


def signoffBefore(s: Any, start: Any) -> Any:
    j: Any = start - 1
    while ((j >= 0) and ((start - j) < 8)) and ((js.ch(s, j) == " ") or (js.ch(s, j) == "\t")):
        j -= 1
    if j < 0:
        return False
    c: Any = js.ch(s, j)
    if ((c == "\u2014") or (c == "\u2013")) or ((c == "-") and (js.ch(s, j - 1) == "-")):
        k: Any = (j - 2) if c == "-" else (j - 1)
        while ((k >= 0) and ((j - k) < 8)) and ((js.ch(s, k) == " ") or (js.ch(s, k) == "\t")):
            k -= 1
        return (k < 0) or (js.ch(s, k) in "\n.!?")
    if c == "\n":
        j -= 1
        if js.ch(s, j) == "\r":
            j -= 1
        while (j >= 0) and ((js.ch(s, j) == " ") or (js.ch(s, j) == "\t")):
            j -= 1
    if js.ch(s, j) != ",":
        return False
    ls: Any = lineStart(s, j)
    return SIGNOFF_RE.test(s[ls:j].strip(js.WS))


def tableCell(s: Any, start: Any, end: Any) -> Any:
    a: Any = start - 1
    while (a >= 0) and ((js.ch(s, a) == " ") or (js.ch(s, a) == "\t")):
        a -= 1
    b: Any = end
    while (b < len(s)) and ((js.ch(s, b) == " ") or (js.ch(s, b) == "\t")):
        b += 1
    if (js.ch(s, a) != "|") or (js.ch(s, b) != "|"):
        return False
    # header row: the next line is the |---| separator
    nl: Any = b
    while ((nl < len(s)) and ((nl - b) < SPAN)) and (js.ch(s, nl) != "\n"):
        nl += 1
    if js.ch(s, nl) != "\n":
        return True
    nl += 1
    return not _RE_51.test(s[nl:nl + 12])


def labelLine(s: Any, start: Any, end: Any) -> Any:
    a: Any = start - 1
    while ((a >= 0) and ((start - a) < 8)) and ((js.ch(s, a) == " ") or (js.ch(s, a) == "\t")):
        a -= 1
    if ((js.ch(s, a) != ":") or (a == 0)) or (js.ch(s, a - 1) == ":"):
        return False
    b: Any = end
    if js.ch(s, b) == ".":
        b += 1
    while (b < len(s)) and (((js.ch(s, b) == " ") or (js.ch(s, b) == "\t")) or (js.ch(s, b) == "\r")):
        b += 1
    return (b >= len(s)) or (js.ch(s, b) == "\n")


# "GitHub", "PowerShell", "JavaScript" (but not "McDonald", "MacArthur", "DeVito")
def isCamelBrand(w: Any) -> Any:
    if not _RE_52.test(w):
        return False
    return not _RE_53.test(w)


def hasLower(text: Any) -> Any:
    for ch in text:
        if isLowerU(ch):
            return True
    return False


def isNameGap(s: Any, from_: Any, to: Any) -> Any:
    if (to - from_) == 1:
        return ((js.ch(s, from_) == " ") or (js.ch(s, from_) == "\t")) or (js.ch(s, from_) == "-")
    if ((to - from_) > 4) or (to <= from_):
        return False
    for k in range(from_, to):
        c: Any = js.ch(s, k)
        if (c != " ") and (c != "\t"):
            return False
    return True


def proseFollows(s: Any, end: Any) -> Any:
    k: Any = end
    if (js.ch(s, k) == "'") or (js.ch(s, k) == "\u2019"):
        return True
    while ((k < len(s)) and ((k - end) < 4)) and ((js.ch(s, k) == " ") or (js.ch(s, k) == "\t")):
        k += 1
    if (k == end) or (k >= len(s)):
        return False
    cp: Any = js.cp(s, k)
    ch: Any = js.from_code(cp)
    return isLowerU(ch) or ((cp >= 48) and (cp <= 57))


# ────────────────────────────────────────────────────────────────────────────
# Overlap resolution + date/number tiebreaker
# ────────────────────────────────────────────────────────────────────────────
def applyDateNumberTiebreaker(candidates: Any, output: Any) -> Any:
    relUnit: Any = _RE_54
    sentences: Any = splitSentencesOriginal(output)
    toDrop: Any = js.JSSet()
    # HARDENING(F26): the twin lookup and the nearby-date scan were both
    # O(candidates²) (9–11 s on 200 KB of "3 days "). Twins are now found through
    # a span-keyed map and nearby dates through a start-sorted list.
    numberAt: Any = {}
    dates: Any = []
    for i in range(len(candidates)):
        c: Any = candidates[i]
        if c.type == "number":
            k: Any = js.s(c.start) + ":" + js.s(c.end)
            if not (k in numberAt):
                numberAt[k] = i
        elif c.type == "date":
            dates.append(i)
    js.sort(dates, (lambda x, y: candidates[x].start - candidates[y].start))
    datePos: Any = {}
    js.for_each(dates, (lambda ci, k_2: datePos.__setitem__(ci, k_2)), 2)
    sIdx: Any = 0
    for i in dates:
        a: Any = candidates[i]
        if not relUnit.test(a.text):
            continue
        twinNumberIdx: Any = numberAt.get(js.s(a.start) + ":" + js.s(a.end))
        if twinNumberIdx is None:
            continue
        while (sIdx < len(sentences)) and (sentences[sIdx][1] < a.end):
            sIdx += 1
        sentence: Any = js.at(sentences, sIdx) if (sIdx < len(sentences)) and (sentences[sIdx][0] <= a.start) else None
        if sentence is None:
            # Default to number, drop the date candidate.
            toDrop.add(i)
            continue
        hasNearbyDate: Any = False
        k0: Any = datePos.get(i)
        for dir_ in [-1, 1]:
            k = k0 + dir_
            steps: Any = 0
            while ((k >= 0) and (k < len(dates))) and (steps < 24):
                other: Any = candidates[dates[k]]
                if (other.start < sentence[0]) or (other.end > sentence[1]):
                    k += dir_
                    steps += 1
                    continue
                dist: Any = min(abs(other.start - a.end), abs(other.end - a.start))
                if dist <= 30:
                    hasNearbyDate = True
                    break
                k += dir_
                steps += 1
            if hasNearbyDate:
                break
        if hasNearbyDate:
            toDrop.add(twinNumberIdx)
        else:
            toDrop.add(i)
    if len(toDrop) == 0:
        return
    w: Any = 0
    for r in range(len(candidates)):
        if not (r in toDrop):
            js.setidx(candidates, ((w := w + 1) - 1), candidates[r])
    del candidates[w:]


def splitSentencesOriginal(s: Any) -> Any:
    out: Any = []
    start: Any = 0
    i: Any = 0
    while i < len(s):
        c: Any = js.ch(s, i)
        if ((c != ".") and (c != "!")) and (c != "?"):
            i += 1
            continue
        prev: Any = js.ch(s, i - 1) if i > 0 else ""
        next_: Any = js.ch(s, i + 1) if (i + 1) < len(s) else ""
        isDecimal: Any = ((((((c == ".") and (prev != "")) and (prev >= "0")) and (prev <= "9")) and (next_ != "")) and (next_ >= "0")) and (next_ <= "9")
        if isDecimal:
            i += 1
            continue
        if (next_ == "") or _RE_10.test(next_):
            out.append([start, i + 1])
            j: Any = i + 1
            while (j < len(s)) and _RE_10.test(js.ch(s, j)):
                j += 1
            start = j
            i = j - 1
        i += 1
    if start < len(s):
        out.append([start, len(s)])
    return out


def resolveOverlaps(candidates: Any) -> Any:
    # Sort by (start asc, length desc, priority desc) — longer/higher-priority
    # candidates are accepted first; shorter overlapping candidates are dropped.
    def _f2(a: Any, b: Any) -> Any:
        if a.start != b.start:
            return a.start - b.start
        lenA: Any = a.end - a.start
        lenB: Any = b.end - b.start
        if lenA != lenB:
            return lenB - lenA
        return b.priority - a.priority
    sorted_: Any = js.sort(candidates[:], _f2)
    accepted: Any = []
    # HARDENING(F26): `accepted.find(...)` inside this loop was O(n²) (33k number
    # entities → 1.8 s; 50k quotes → 3.7 s). Accepted spans are disjoint and in
    # start order, so the only span a new candidate can overlap is the last one.
    lastEnd: Any = -1
    for cand in sorted_:
        if cand.start >= lastEnd:
            accepted.append(cand)
            lastEnd = cand.end
        elif ((cand.end > lastEnd) and (cand.priority > PRIORITY.proper_noun)) and (js.at(accepted, len(accepted) - 1).type == "proper_noun"):
            # HARDENING(F04): a heuristic proper-noun span ("Due March") must not
            # swallow the start of a precise entity ("March 4, 2026") it merely
            # overlaps; the precise one replaces it.
            js.setidx(accepted, len(accepted) - 1, cand)
            lastEnd = cand.end
    # Dedupe and sort by start.
    seen: Any = js.JSSet()
    uniq: Any = []
    for e in accepted:
        key: Any = js.s(e.start) + ":" + js.s(e.end) + ":" + e.type
        if key in seen:
            continue
        seen.add(key)
        _t3 = e
        _p = _t3.priority
        rest = js.omit(_t3, "priority")
        uniq.append(rest)
    js.sort(uniq, (lambda a, b: a.start - b.start))
    return uniq


# Priority for overlap resolution: when two candidates overlap and one is not
# strictly contained in the other, the higher-priority span wins. Ties broken
# by longer span first.
PRIORITY: Any = js.Obj(url=7, quoted_string=6, citation=5, identifier=4, date=3, number=2, proper_noun=1)
CITATION_PHRASES: Any = ["according to", "per the", "as stated in", "from the", "the report says", "the document mentions", "they said", "you said"]
KNOWN_TLDS: Any = js.JSSet(["com", "org", "net", "io", "ai", "dev", "app", "co", "gov", "edu", "info", "me", "us", "uk", "de", "fr", "jp", "cn", "ru", "br", "in", "tech", "so", "xyz", "site", "cloud", "page"])
# HARDENING(F16): every bounded quantifier below uses this cap. An unbounded
# `[^)]*` / `[^}]+` / `[^\]]+` restarted at every offset of "a(a(a(…" and made
# the scan quadratic (14–16 s on 200 KB).
SPAN: Any = 256
NON_ASCII: Any = js.re("[^\\x00-\\x7F]", "")
# HARDENING(R3-13): enclosing marks (\p{Me}: keycap U+20E3, circle U+20DD)
# are visible and are not obfuscation.
OBF_DIGIT_RE: Any = js.re("\\p{Nd}[\\p{Mn}\\p{Mc}\\p{Cf}]+(?=\\p{Nd})", "gu")
OBF_LETTER_RE: Any = js.re("\\p{L}\\p{Cf}+(?=\\p{L})", "gu")
SPACE_RE: Any = js.re("\\s", "")
# ────────────────────────────────────────────────────────────────────────────
# Scanners — each emits candidates of one type, in document order.
# ────────────────────────────────────────────────────────────────────────────
URL_TRAILING: Any = js.re("[.,;:!?)\\]]", "")
# HARDENING(I-11): e-mail addresses. Read as a URL on their domain, so
# "mallory@acme.com" was grounded by "dana@acme.com". An address is now one
# entity, compared whole (local part case-insensitive). Bounded quantifiers,
# start pinned by the look-behind: linear.
EMAIL_RE: Any = js.re("(?<![\\w.%+-])[\\w.%+-]{1,64}@[a-z0-9-]{1,63}(?:\\.[a-z0-9-]{1,63}){1,8}(?![\\w-])", "gi")
EMAIL_SHAPE_RE: Any = js.re("^[\\w.%+-]{1,64}@[a-z0-9-]{1,63}(?:\\.[a-z0-9-]{1,63}){1,8}$", "i")
# HARDENING(F07): typographic quote pairs. LLM output routinely uses curly
# quotes; the original scanner only knew the three ASCII delimiters, so a
# fabricated “quotation” was never extracted (→ INDETERMINATE, unflagged).
QUOTE_CLOSERS: Any = {"\"": "\"", "'": "'", "`": "`", "\u201c": "\u201d", "\u2018": "\u2019", "\u00ab": "\u00bb", "\u201e": "\u201c\u201d", "\u300c": "\u300d", "\u300e": "\u300f", "\u05f4": "\u05f4"}
# HARDENING(R4-3): "from the KB article", "per the docs", "according to the
# logs": a generic source noun with no title or identifier names no specific
# source, so it is not a citation entity. Kept: a title or id after it
# ("KB article \"Refund policy\"", "the ticket 8830") or a qualifier before
# it ("the Q3 report", "the MDN docs").
GENERIC_SOURCE: Any = js.JSSet(["kb", "knowledge", "base", "knowledgebase", "article", "articles", "doc", "docs", "documentation", "readme", "changelog", "runbook", "playbook", "ticket", "tickets", "pr", "prs", "pull", "request", "log", "logs", "wiki", "faq", "faqs", "manual", "guide", "handbook", "notes", "report", "document", "spec", "specs", "thread", "issue", "page", "website", "site", "output", "results", "result", "search", "tool", "email", "message", "conversation", "transcript", "policy", "help", "center", "centre", "file", "files", "data", "table", "dashboard", "api", "response", "error", "trace", "stack", "commit", "diff", "release", "repo", "repository", "code", "codebase", "source", "user", "customer", "system", "context", "above", "below", "previous", "latest", "current", "relevant", "same", "attached", "linked", "official", "internal", "original", "support"])
SOURCE_LEAD: Any = js.JSSet(["the", "a", "an", "this", "that", "these", "those", "our", "your", "my", "its", "their"])
SLASH_WORDS: Any = js.JSSet(["and/or", "either/or", "he/she", "his/her", "him/her", "s/he", "yes/no", "n/a", "w/o", "i/o", "on/off", "true/false", "input/output", "read/write", "client/server", "pass/fail", "km/h", "tcp/ip", "a/b"])
DOTTED_WORDS: Any = js.re("^(?:e\\.g|i\\.e|a\\.m|p\\.m|u\\.s|u\\.k|u\\.s\\.a|u\\.n|ph\\.d)$", "i")
# HARDENING(F16): identifier head. The original `\\b[a-zA-Z_$][\\w$]*` could
# start at every `$`/digit boundary of "$1$1$1…" and run to the end of the
# text each time (>20 s on 200 KB). A look-behind pins the start to a real
# token start and the length is bounded.
ID_START: Any = "(?<![\\w$])[a-zA-Z_$][\\w$]{0," + js.s(SPAN) + "}"
# ────────────────────────────────────────────────────────────────────────────
# Dates
# ────────────────────────────────────────────────────────────────────────────
MONTH_SRC: Any = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
MONTH_PREFIXES: Any = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
# ────────────────────────────────────────────────────────────────────────────
# Numbers
# ────────────────────────────────────────────────────────────────────────────
CURRENCY: Any = "$\u20ac\u00a3\u00a5\u20aa\u20bd\u20b9"
MULT_WORDS: Any = js.new_map([["thousand", 3], ["million", 6], ["billion", 9], ["trillion", 12], ["mn", 6], ["bn", 9], ["\u05d0\u05dc\u05e3", 3], ["\u05de\u05d9\u05dc\u05d9\u05d5\u05df", 6], ["\u05de\u05dc\u05d9\u05d5\u05df", 6], ["\u05de\u05d9\u05dc\u05d9\u05d0\u05e8\u05d3", 9]])
PERCENT_WORDS: Any = js.JSSet(["percent", "pct", "\u05d0\u05d7\u05d5\u05d6", "\u05d0\u05d7\u05d5\u05d6\u05d9\u05dd"])
LETTERS_AT: Any = js.re("\\p{L}{1,40}", "uy")
RANGE_SEP_RE: Any = js.re("^(?:\\s{0,2}[-\\u{2013}\\u{2014}]\\s{0,2}|\\s{1,3}to\\s{1,3})$", "iu")
AND_SEP_RE: Any = js.re("^\\s{1,3}and\\s{1,3}$", "i")
BETWEEN_RE: Any = js.re("\\bbetween\\s{1,3}$", "i")
AMPM_DASH_RE: Any = js.re("\\d[ \\t]?[ap]m-$", "i")
# HARDENING(R3-4): bound words right before a number (or, for maximum /
# minimum, a short noun phrase and "is" / "of" / ":" in between).
BOUND_HI_RE: Any = js.re("(?:\\bup[ \\t]{1,3}to|\\bat[ \\t]{1,3}most|\\bno[ \\t]{1,3}more[ \\t]{1,3}than|\\bnot[ \\t]{1,3}more[ \\t]{1,3}than|\\bmax(?:imum)?\\.?(?:[ \\t]{1,3}of)?|\\bmax(?:imum)?(?:[ \\t]{1,3}\\p{L}{1,20}){1,3}(?:[ \\t]{1,3}(?:is|of|was|are)|[ \\t]{0,3}[:=]))[ \\t]{1,3}$", "iu")
BOUND_LO_RE: Any = js.re("(?:\\bat[ \\t]{1,3}least|\\bno[ \\t]{1,3}(?:fewer|less)[ \\t]{1,3}than|\\bnot[ \\t]{1,3}(?:fewer|less)[ \\t]{1,3}than|\\bmin(?:imum)?\\.?(?:[ \\t]{1,3}of)?|\\bmin(?:imum)?(?:[ \\t]{1,3}\\p{L}{1,20}){1,3}(?:[ \\t]{1,3}(?:is|of|was|are)|[ \\t]{0,3}[:=]))[ \\t]{1,3}$", "iu")
# HARDENING(R-H3): bounded, non-nested patterns (linear).
PHONE_RE: Any = js.re("(?<![\\w+-])(?:\\+\\d{1,3}[ .-]?)?(?:\\(\\d{3}\\) ?|\\d{3}[ .-])\\d{3}[ .-]\\d{4}(?![\\w-])|(?<![\\w-])\\d{3}-\\d{4}(?![\\w-])", "g")
ISO_DATE_RE: Any = js.re("(?<![\\w-])\\d{4}-\\d{2}-\\d{2}(?![\\w-])", "g")
# HARDENING(R4-2): a year-month cell, 1900-01 .. 2099-12.
YEAR_MONTH_RE: Any = js.re("(?<![\\w-])(?:19|20)\\d{2}-(?:0[1-9]|1[0-2])(?![\\w-])", "g")
# HARDENING(R3-10/R3-12): "ORD-5000"-shaped ids in a context view, with the
# boundaries the token-aligned text search applies, for the id index.
ID_SCAN_RE: Any = js.re("(?<![\\p{L}\\p{N}_])\\p{L}[\\p{L}\\p{N}]{0,15}-(\\d{1,24})(?![\\p{L}\\p{N}_]|[.,]\\d)", "gu")
ID_SHAPE_RE: Any = js.re("^\\p{L}[\\p{L}\\p{N}]{0,15}-\\d{1,24}$", "u")
# HARDENING(R3-10): "Order 5000", "Ticket #2291": a bare number named by an
# id noun (or written after "#") may match the numeric tail of an id.
ID_NOUN_RE: Any = js.re("(?:\\b(?:order|ticket|case|invoice|issue|pr|incident|request|ref|po)(?:[ \\t]{1,3}(?:no\\.?|number|id))?[ \\t]{1,3}#?|#)$", "i")
# HARDENING(R-H3): currency symbol / ISO code → canonical code. "$" is read as
# USD; a currency-bearing output never matches a different currency.
CURRENCY_CODE: Any = {"$": "USD", "\u20ac": "EUR", "\u00a3": "GBP", "\u00a5": "JPY", "\u20aa": "ILS", "\u20bd": "RUB", "\u20b9": "INR", "usd": "USD", "eur": "EUR", "gbp": "GBP", "jpy": "JPY", "ils": "ILS", "nis": "ILS", "rub": "RUB", "inr": "INR", "cad": "CAD", "aud": "AUD", "chf": "CHF", "cny": "CNY", "nzd": "NZD", "hkd": "HKD", "sgd": "SGD", "mxn": "MXN", "brl": "BRL"}
# HARDENING(R3-11): dollar prefixes → their own currency code.
DOLLAR_PREFIX: Any = {"C": "CAD", "CA": "CAD", "A": "AUD", "AU": "AUD", "NZ": "NZD", "HK": "HKD", "S": "SGD", "MX": "MXN", "R": "BRL", "US": "USD"}
# HARDENING(R3-7): currency words after an amount, mapped to the same codes as
# the symbols. "pound(s)" alone is a weight; "pounds sterling" is GBP.
CURRENCY_WORDS: Any = js.new_map([["dollar", "USD"], ["dollars", "USD"], ["euro", "EUR"], ["euros", "EUR"], ["shekel", "ILS"], ["shekels", "ILS"], ["yen", "JPY"], ["rupee", "INR"], ["rupees", "INR"], ["franc", "CHF"], ["francs", "CHF"]])
DOLLAR_NATION: Any = js.new_map([["us", "USD"], ["canadian", "CAD"], ["australian", "AUD"], ["singapore", "SGD"], ["hk", "HKD"]])
WORD2_AT: Any = js.re("(\\p{L}{1,12})(?:[ \\t](\\p{L}{1,12}))?", "uy")
# HARDENING(R-M2): closed list of measurement units → canonical unit.
MEASURE_UNITS: Any = js.new_map([["mg", "mg"], ["g", "g"], ["kg", "kg"], ["mcg", "mcg"], ["\u00b5g", "mcg"], ["\u03bcg", "mcg"], ["ug", "mcg"], ["lb", "lb"], ["lbs", "lb"], ["oz", "oz"], ["ml", "ml"], ["l", "l"], ["km", "km"], ["m", "m"], ["cm", "cm"], ["mm", "mm"], ["mi", "mi"], ["ft", "ft"], ["in", "in"], ["ms", "ms"], ["s", "s"], ["sec", "s"], ["secs", "s"], ["second", "s"], ["seconds", "s"], ["min", "min"], ["mins", "min"], ["minute", "min"], ["minutes", "min"], ["h", "h"], ["hr", "h"], ["hrs", "h"], ["hour", "h"], ["hours", "h"], ["day", "d"], ["days", "d"], ["week", "wk"], ["weeks", "wk"], ["month", "mo"], ["months", "mo"], ["year", "yr"], ["years", "yr"], ["bp", "bps"], ["bps", "bps"], ["kb", "kb"], ["mb", "mb"], ["gb", "gb"], ["tb", "tb"], ["kwh", "kwh"], ["am", "am"], ["pm", "pm"], ["gram", "g"], ["grams", "g"], ["gramme", "g"], ["grammes", "g"], ["milligram", "mg"], ["milligrams", "mg"], ["microgram", "mcg"], ["micrograms", "mcg"], ["kilogram", "kg"], ["kilograms", "kg"], ["kilo", "kg"], ["kilos", "kg"], ["litre", "l"], ["litres", "l"], ["liter", "l"], ["liters", "l"], ["millilitre", "ml"], ["millilitres", "ml"], ["milliliter", "ml"], ["milliliters", "ml"], ["metre", "m"], ["metres", "m"], ["meter", "m"], ["meters", "m"], ["kilometre", "km"], ["kilometres", "km"], ["kilometer", "km"], ["kilometers", "km"], ["centimetre", "cm"], ["centimetres", "cm"], ["centimeter", "cm"], ["centimeters", "cm"], ["millimetre", "mm"], ["millimetres", "mm"], ["millimeter", "mm"], ["millimeters", "mm"], ["mile", "mi"], ["miles", "mi"], ["pound", "lb"], ["pounds", "lb"], ["ounce", "oz"], ["ounces", "oz"], ["inch", "in"], ["inches", "in"], ["foot", "ft"], ["feet", "ft"], ["millisecond", "ms"], ["milliseconds", "ms"], ["msec", "ms"], ["kilobyte", "kb"], ["kilobytes", "kb"], ["megabyte", "mb"], ["megabytes", "mb"], ["gigabyte", "gb"], ["gigabytes", "gb"], ["terabyte", "tb"], ["terabytes", "tb"]])
# written glued only: "5in" is inches, "5 in the box" is not
GLUED_ONLY: Any = js.JSSet(["in"])
UNIT_WORD_AT: Any = js.re("[\\p{L}\u00b5]{1,12}", "uy")
# HARDENING(F21): spelled-out numbers. "forty-seven thousand" carried no
# extractable entity, so an agent could launder any figure past the gate by
# writing it in words. English cardinals are parsed to the same canonical key
# as digits, on both sides. Bare small cardinals ("one" … "twelve") are left
# alone — they are ordinary prose far more often than they are data.
NUM_UNITS: Any = js.new_map([["zero", 0], ["one", 1], ["two", 2], ["three", 3], ["four", 4], ["five", 5], ["six", 6], ["seven", 7], ["eight", 8], ["nine", 9], ["ten", 10], ["eleven", 11], ["twelve", 12], ["thirteen", 13], ["fourteen", 14], ["fifteen", 15], ["sixteen", 16], ["seventeen", 17], ["eighteen", 18], ["nineteen", 19]])
NUM_TENS: Any = js.new_map([["twenty", 20], ["thirty", 30], ["forty", 40], ["fifty", 50], ["sixty", 60], ["seventy", 70], ["eighty", 80], ["ninety", 90]])
NUM_SCALES: Any = js.new_map([["thousand", 1e3], ["million", 1e6], ["billion", 1e9], ["trillion", 1e12]])
NUM_WORD_SRC: Any = "|".join(js.sort([*list(NUM_UNITS.keys()), *list(NUM_TENS.keys()), "hundred", *list(NUM_SCALES.keys())], (lambda x, y: len(y) - len(x))))
NUM_WORDS_RE: Any = js.re("(?<![\\p{L}\\p{N}_-])(?:" + NUM_WORD_SRC + ")(?:(?:[ -]| and )(?:" + NUM_WORD_SRC + ")){0,12}(?![\\p{L}\\p{N}_])", "giu")
NOT_UNITS: Any = js.JSSet(["today", "tomorrow", "yesterday", "am", "pm", "total", "per", "out", "times", "more", "less"])
# ────────────────────────────────────────────────────────────────────────────
# Proper nouns
# ────────────────────────────────────────────────────────────────────────────
# HARDENING(F03): honorifics that introduce a personal name in scripts with no
# capital letters. The one or two words that follow are extracted as a name.
HONORIFICS: Any = js.JSSet(["\u05d4\u05e8\u05d1", "\u05e8\u05d1\u05d9", "\u05e8'", "\u05de\u05e8", "\u05d2\u05d1'", "\u05d2\u05d1\u05e8\u05ea", "\u05d3\"\u05e8", "\u05e4\u05e8\u05d5\u05e4'", "\u05d0\u05d3\u05de\u05d5\"\u05e8", "\u05d4\u05e8\u05d1\u05d9", "\u05db\"\u05e7", "\u05de\u05e8\u05df", "\u05d4\u05d2\u05d0\u05d5\u05df", "\u05e8\u05d1\u05e0\u05d5", "\u05e8\u05d1\u05d9\u05e0\u05d5", "\u05d4\u05e8\u05d4\"\u05d2", "\u05d4\u05e8\u05d4\"\u05e7", "\u0627\u0644\u0633\u064a\u062f", "\u0627\u0644\u0633\u064a\u062f\u0629", "\u0627\u0644\u062f\u0643\u062a\u0648\u0631", "\u0627\u0644\u062f\u0643\u062a\u0648\u0631\u0629", "\u0627\u0644\u0634\u064a\u062e", "\u0627\u0644\u0623\u0633\u062a\u0627\u0630", "\u0627\u0644\u0631\u0626\u064a\u0633"])
UNCASED_STOPWORDS: Any = js.JSSet(["\u05e9\u05dc", "\u05d0\u05ea", "\u05e2\u05dc", "\u05e2\u05dd", "\u05d0\u05dc", "\u05dc\u05d0", "\u05db\u05d9", "\u05d6\u05d4", "\u05d6\u05d5", "\u05d6\u05d0\u05ea", "\u05d4\u05d5\u05d0", "\u05d4\u05d9\u05d0", "\u05d4\u05dd", "\u05d4\u05df", "\u05d0\u05e0\u05d9", "\u05d0\u05e0\u05d7\u05e0\u05d5", "\u05d0\u05ea\u05d4", "\u05d0\u05ea\u05dd", "\u05d2\u05dd", "\u05d0\u05d5", "\u05d0\u05d1\u05dc", "\u05d0\u05dd", "\u05db\u05dc", "\u05db\u05de\u05d5", "\u05e8\u05e7", "\u05e2\u05d5\u05d3", "\u05d9\u05e9", "\u05d0\u05d9\u05df", "\u05d4\u05d9\u05d4", "\u05d4\u05d9\u05ea\u05d4", "\u05d4\u05d9\u05d9\u05ea\u05d4", "\u05d4\u05d9\u05d5", "\u05d9\u05d4\u05d9\u05d4", "\u05dc\u05d4\u05d9\u05d5\u05ea", "\u05de\u05d4", "\u05de\u05d9", "\u05d0\u05d9\u05da", "\u05dc\u05de\u05d4", "\u05db\u05d0\u05e9\u05e8", "\u05d0\u05e9\u05e8", "\u05db\u05da", "\u05db\u05df", "\u05dc\u05e4\u05d9", "\u05d1\u05d9\u05df", "\u05e2\u05d3", "\u05d0\u05d7\u05e8\u05d9", "\u05dc\u05e4\u05e0\u05d9", "\u05ea\u05d7\u05ea", "\u05de\u05d0\u05d5\u05d3", "\u05d9\u05d5\u05ea\u05e8", "\u05e4\u05d7\u05d5\u05ea", "\u05db\u05d1\u05e8", "\u05d0\u05d6", "\u05e9\u05dd", "\u05e4\u05d4", "\u05db\u05d0\u05df", "\u05d4\u05d6\u05d4", "\u05d4\u05d6\u05d0\u05ea", "\u05d0\u05dc\u05d4", "\u05d0\u05dc\u05d5", "\u05d9\u05d3\u05d9", "\u05d0\u05d7\u05d3", "\u05d0\u05d7\u05ea", "\u05e9\u05e0\u05d9", "\u05e9\u05ea\u05d9", "\u05d3\u05d1\u05e8", "\u05d0\u05de\u05e8", "\u05d5\u05db\u05d5", "\u05e9\u05dc\u05d5", "\u05e9\u05dc\u05d4", "\u05e9\u05dc\u05d4\u05dd", "\u05d0\u05d5\u05ea\u05d5", "\u05d0\u05d5\u05ea\u05d4", "\u05d0\u05d5\u05ea\u05dd", "\u0641\u064a", "\u0645\u0646", "\u0639\u0644\u0649", "\u0625\u0644\u0649", "\u0627\u0644\u0649", "\u0639\u0646", "\u0645\u0639", "\u0647\u0630\u0627", "\u0647\u0630\u0647", "\u0630\u0644\u0643", "\u0627\u0644\u062a\u064a", "\u0627\u0644\u0630\u064a", "\u0623\u0646", "\u0627\u0646", "\u0625\u0646", "\u0643\u0627\u0646", "\u0643\u0627\u0646\u062a", "\u0644\u0627", "\u0645\u0627", "\u0644\u0645", "\u0644\u0646", "\u0642\u062f", "\u0647\u0648", "\u0647\u064a", "\u0647\u0645", "\u0623\u0648", "\u0627\u0648", "\u062b\u0645", "\u0628\u064a\u0646", "\u0643\u0644", "\u0628\u0639\u062f", "\u0642\u0628\u0644", "\u0639\u0646\u062f", "\u062d\u062a\u0649", "\u0625\u0630\u0627", "\u0627\u0630\u0627", "\u0644\u0643\u0646", "\u0623\u064a", "\u0646\u062d\u0646", "\u0623\u0646\u0627", "\u0627\u0646\u0627", "\u0623\u0646\u062a", "\u0643\u0645\u0627"])
# HARDENING(R3-1): closed lists of Hebrew / Arabic verbs that commonly follow
# a name after an honorific ("הרב כהן ימסור", "الشيخ أحمد قال"), plus the
# honorific suffixes written after a name (שליט"א, ז"ל). Such a word is never
# part of the name. A one-letter conjunction prefix (ו / و / ف) is seen through.
UNCASED_VERBS: Any = js.JSSet(["\u05d0\u05de\u05e8", "\u05d0\u05de\u05e8\u05d4", "\u05d0\u05d5\u05de\u05e8", "\u05d0\u05d5\u05de\u05e8\u05ea", "\u05d9\u05d0\u05de\u05e8", "\u05ea\u05d0\u05de\u05e8", "\u05de\u05e1\u05e8", "\u05de\u05e1\u05e8\u05d4", "\u05de\u05d5\u05e1\u05e8", "\u05de\u05d5\u05e1\u05e8\u05ea", "\u05d9\u05de\u05e1\u05d5\u05e8", "\u05d9\u05de\u05e1\u05e8", "\u05d9\u05d9\u05de\u05e1\u05e8", "\u05ea\u05de\u05e1\u05d5\u05e8", "\u05dc\u05d9\u05de\u05d3", "\u05dc\u05d9\u05de\u05d3\u05d4", "\u05de\u05dc\u05de\u05d3", "\u05de\u05dc\u05de\u05d3\u05ea", "\u05d9\u05dc\u05de\u05d3", "\u05d9\u05dc\u05de\u05d3\u05d5", "\u05ea\u05dc\u05de\u05d3", "\u05db\u05ea\u05d1", "\u05db\u05ea\u05d1\u05d4", "\u05db\u05d5\u05ea\u05d1", "\u05db\u05d5\u05ea\u05d1\u05ea", "\u05d9\u05db\u05ea\u05d5\u05d1", "\u05d0\u05d9\u05e9\u05e8", "\u05d0\u05d9\u05e9\u05e8\u05d4", "\u05de\u05d0\u05e9\u05e8", "\u05de\u05d0\u05e9\u05e8\u05ea", "\u05d9\u05d0\u05e9\u05e8", "\u05ea\u05d0\u05e9\u05e8", "\u05d4\u05d5\u05d3\u05d9\u05e2", "\u05d4\u05d5\u05d3\u05d9\u05e2\u05d4", "\u05de\u05d5\u05d3\u05d9\u05e2", "\u05d9\u05d5\u05d3\u05d9\u05e2", "\u05e2\u05e0\u05d4", "\u05e2\u05e0\u05ea\u05d4", "\u05e2\u05d5\u05e0\u05d4", "\u05d9\u05e2\u05e0\u05d4", "\u05d4\u05e9\u05d9\u05d1", "\u05d4\u05e9\u05d9\u05d1\u05d4", "\u05d9\u05e9\u05d9\u05d1", "\u05d1\u05d9\u05e7\u05e9", "\u05d1\u05d9\u05e7\u05e9\u05d4", "\u05de\u05d1\u05e7\u05e9", "\u05d9\u05d1\u05e7\u05e9", "\u05d4\u05e1\u05d1\u05d9\u05e8", "\u05d4\u05e1\u05d1\u05d9\u05e8\u05d4", "\u05de\u05e1\u05d1\u05d9\u05e8", "\u05d9\u05e1\u05d1\u05d9\u05e8", "\u05d4\u05d2\u05d9\u05e2", "\u05d4\u05d2\u05d9\u05e2\u05d4", "\u05d9\u05d2\u05d9\u05e2", "\u05ea\u05d2\u05d9\u05e2", "\u05d3\u05d9\u05d1\u05e8", "\u05d3\u05d9\u05d1\u05e8\u05d4", "\u05de\u05d3\u05d1\u05e8", "\u05d9\u05d3\u05d1\u05e8", "\u05d9\u05d3\u05d1\u05e8\u05d5", "\u05ea\u05d3\u05d1\u05e8", "\u05d7\u05ea\u05dd", "\u05d7\u05ea\u05de\u05d4", "\u05d9\u05d7\u05ea\u05d5\u05dd", "\u05e9\u05dc\u05d7", "\u05e9\u05dc\u05d7\u05d4", "\u05d9\u05e9\u05dc\u05d7", "\u05e4\u05e1\u05e7", "\u05e4\u05d5\u05e1\u05e7", "\u05d9\u05e4\u05e1\u05d5\u05e7", "\u05e7\u05d1\u05e2", "\u05e7\u05d1\u05e2\u05d4", "\u05d4\u05d7\u05dc\u05d9\u05d8", "\u05d4\u05d7\u05dc\u05d9\u05d8\u05d4", "\u05d9\u05d7\u05dc\u05d9\u05d8", "\u05d4\u05e6\u05d9\u05d2", "\u05d4\u05e6\u05d9\u05d2\u05d4", "\u05d9\u05e6\u05d9\u05d2", "\u05d4\u05e9\u05ea\u05ea\u05e3", "\u05d9\u05e9\u05ea\u05ea\u05e3", "\u05e4\u05ea\u05d7", "\u05d9\u05e4\u05ea\u05d7", "\u05e1\u05d9\u05d9\u05dd", "\u05d9\u05e1\u05d9\u05d9\u05dd", "\u05d4\u05e0\u05d7\u05d4", "\u05d9\u05e0\u05d7\u05d4", "\u05e0\u05d0\u05dd", "\u05d9\u05e0\u05d0\u05dd", "\u05d3\u05e8\u05e9", "\u05d9\u05d3\u05e8\u05d5\u05e9", "\u05d9\u05ea\u05e7\u05d9\u05d9\u05dd", "\u05ea\u05ea\u05e7\u05d9\u05d9\u05dd", "\u05d4\u05ea\u05e7\u05d9\u05d9\u05dd", "\u05d4\u05ea\u05e7\u05d9\u05d9\u05de\u05d4", "\u05de\u05ea\u05e7\u05d9\u05d9\u05dd", "\u05d9\u05d7\u05d5\u05dc", "\u05e0\u05e4\u05d8\u05e8", "\u05e0\u05e4\u05d8\u05e8\u05d4", "\u05e0\u05d5\u05dc\u05d3", "\u05e0\u05d5\u05dc\u05d3\u05d4", "\u05e1\u05d9\u05e8\u05d1", "\u05e1\u05d9\u05e8\u05d1\u05d4", "\u05d3\u05d7\u05d4", "\u05d8\u05e2\u05df", "\u05d8\u05e2\u05e0\u05d4", "\u05d4\u05d5\u05e1\u05d9\u05e3", "\u05d4\u05d5\u05e1\u05d9\u05e4\u05d4", "\u05e6\u05d9\u05d9\u05df", "\u05e6\u05d9\u05d9\u05e0\u05d4", "\u05d4\u05d3\u05d2\u05d9\u05e9", "\u05d4\u05d3\u05d2\u05d9\u05e9\u05d4", "\u05d4\u05d5\u05e8\u05d4", "\u05d4\u05d5\u05e8\u05ea\u05d4", "\u05e9\u05d0\u05dc", "\u05e9\u05d0\u05dc\u05d4", "\u05e9\u05dc\u05d9\u05d8\"\u05d0", "\u05e9\u05dc\u05d9\u05d8\u05d0", "\u05d6\u05e6\"\u05dc", "\u05d6\u05e6\u05d5\u05e7\"\u05dc", "\u05d6\"\u05dc", "\u05e2\"\u05d4", "\u05d4\u05d9\"\u05d3", "\u05e0\"\u05d9", "\u05e9\u05d9\u05d7\u05d9'", "\u05e9\u05d9\u05d7\u05d9", "\u05d6\u05d9\"\u05e2", "\u0642\u0627\u0644", "\u0642\u0627\u0644\u062a", "\u064a\u0642\u0648\u0644", "\u062a\u0642\u0648\u0644", "\u0633\u064a\u0642\u0648\u0644", "\u0623\u0643\u062f", "\u0623\u0643\u062f\u062a", "\u064a\u0624\u0643\u062f", "\u0623\u0639\u0644\u0646", "\u0623\u0639\u0644\u0646\u062a", "\u064a\u0639\u0644\u0646", "\u0643\u062a\u0628", "\u0643\u062a\u0628\u062a", "\u064a\u0643\u062a\u0628", "\u0648\u0627\u0641\u0642", "\u0648\u0627\u0641\u0642\u062a", "\u064a\u0648\u0627\u0641\u0642", "\u0623\u0634\u0627\u0631", "\u0623\u0634\u0627\u0631\u062a", "\u0623\u0648\u0636\u062d", "\u0623\u0648\u0636\u062d\u062a", "\u0635\u0631\u062d", "\u0635\u0631\u062d\u062a", "\u062a\u062d\u062f\u062b", "\u062a\u062d\u062f\u062b\u062a", "\u064a\u062a\u062d\u062f\u062b", "\u0633\u064a\u062a\u062d\u062f\u062b", "\u0623\u0644\u0642\u0649", "\u0623\u0644\u0642\u062a", "\u064a\u0644\u0642\u064a", "\u0633\u064a\u0644\u0642\u064a", "\u062d\u0636\u0631", "\u062d\u0636\u0631\u062a", "\u0633\u064a\u062d\u0636\u0631", "\u0630\u0643\u0631", "\u0630\u0643\u0631\u062a", "\u0623\u0636\u0627\u0641", "\u0623\u0636\u0627\u0641\u062a", "\u0631\u0641\u0636", "\u0631\u0641\u0636\u062a", "\u0637\u0644\u0628", "\u0637\u0644\u0628\u062a", "\u0648\u0642\u0639", "\u0648\u0642\u0639\u062a", "\u0642\u062f\u0645", "\u0642\u062f\u0645\u062a", "\u0633\u064a\u0642\u062f\u0645", "\u0623\u062c\u0627\u0628", "\u0623\u062c\u0627\u0628\u062a", "\u0633\u0623\u0644", "\u0633\u0623\u0644\u062a", "\u0623\u0639\u0644\u0645", "\u0623\u0628\u0644\u063a", "\u0623\u0628\u0644\u063a\u062a", "\u062a\u0648\u0641\u064a", "\u062a\u0648\u0641\u064a\u062a", "\u0648\u0644\u062f", "\u0648\u0644\u062f\u062a", "\u0627\u0641\u062a\u062a\u062d", "\u0633\u064a\u0641\u062a\u062a\u062d", "\u0627\u062e\u062a\u062a\u0645"])
TITLE_BEFORE_DOT: Any = js.re("(?:^|[^\\p{L}])(?:Dr|Mr|Mrs|Ms|Prof|St|Sr|Jr|Rev|Gen|Col|Lt|Sgt|Hon)$", "u")
# HARDENING(R-F04): words that introduce a person.
PERSON_CUES: Any = js.JSSet(["by", "with", "from", "to", "per", "cc"])
HONORIFIC_BEFORE: Any = js.re("(?:^|[^\\p{L}])(?:Dr|Mr|Mrs|Ms|Prof|Mx|Rabbi|Rav|Rebbetzin|Sir|Dame)\\.?[ \\t]{1,3}$", "u")
# HARDENING(R3-2): further cues for a single capitalised word mentioned once
# ("The refund is fine, Henderson said.", "Signed, Henderson", "| Henderson |
# $50 |", "Approver: Henderson", "and Henderson approved it"):
#   - a trailing claim verb, mid-sentence only (a sentence-initial "Refund
#     approved." is a status line, not a name);
#   - a sign-off ("Signed," "Regards," "Best," "Thanks," at line start, or a
#     dash "—" / "-- " at line start or after a sentence end);
#   - alone in a Markdown table cell (header rows excluded);
#   - alone after a label colon at the end of a line.
# "In Python", "the Docker build", "in Excel", "use PowerShell" match none.
TRAILING_CUES: Any = js.JSSet(["said", "says", "approved", "signed", "confirmed", "wrote", "replied", "agreed", "authorised", "authorized", "rejected", "denied"])
SIGNOFF_RE: Any = js.re("^(?:signed|regards|best|best regards|kind regards|warm regards|thanks|thank you|many thanks|cheers|sincerely|yours sincerely|yours truly|respectfully)$", "i")

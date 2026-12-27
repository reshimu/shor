"""JavaScript string, number, array and RegExp semantics for the generated modules.

The classifier is written once, in TypeScript, and translated to Python. This
module supplies the few places where the two languages differ, so the
translated code gives the same answer. Strings are handled as code points, so
lengths and offsets are ordinary Python lengths and offsets.
"""

from __future__ import annotations

import dataclasses
import enum
import functools
import json
import math
import os
import re as _re
import unicodedata
from collections.abc import Callable, Iterable, Iterator, Mapping
from decimal import ROUND_HALF_UP, Decimal
from typing import TYPE_CHECKING, Any

from ._unicode import TABLES

NaN = float("nan")
Infinity = float("inf")
_MAX_SAFE = 9007199254740991

# WhiteSpace + LineTerminator of the ECMAScript specification.
WS = "\t\n\v\f\r \xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


# ---------------------------------------------------------------- objects
class Obj:
    """A plain record: a missing property reads as None."""

    def __init__(self, **kw: Any) -> None:
        self.__dict__.update(kw)

    def __getattr__(self, name: str) -> Any:
        if name.startswith("__"):
            raise AttributeError(name)
        return None

    if TYPE_CHECKING:

        def __setattr__(self, name: str, value: Any) -> None: ...

    def __repr__(self) -> str:
        return f"Obj({self.__dict__!r})"


class JSSet(dict[Any, None]):
    """A set that keeps insertion order."""

    def __init__(self, items: Iterable[Any] = ()) -> None:
        super().__init__(dict.fromkeys(items))

    def add(self, x: Any) -> JSSet:
        self[x] = None
        return self

    def delete(self, x: Any) -> bool:
        if x in self:
            del self[x]
            return True
        return False


class WeakMap:
    """Identity-keyed map. Holds its keys, so it must not outlive one call."""

    def __init__(self) -> None:
        self._d: dict[int, tuple[Any, Any]] = {}

    def get(self, k: Any) -> Any:
        e = self._d.get(id(k))
        return None if e is None else e[1]

    def __contains__(self, k: Any) -> bool:
        return id(k) in self._d

    def __setitem__(self, k: Any, v: Any) -> None:
        self._d[id(k)] = (k, v)

    def clear(self) -> None:
        self._d.clear()


def merge(parts: list[Any], **kw: Any) -> Obj:
    o = Obj()
    for p in parts:
        if p is not None:
            o.__dict__.update(p if isinstance(p, dict) else p.__dict__)
    o.__dict__.update(kw)
    return o


def omit(o: Obj, *names: str) -> Obj:
    return Obj(**{k: v for k, v in o.__dict__.items() if k not in names})


def new_map(entries: Any) -> dict[Any, Any]:
    return {e[0]: e[1] for e in entries}


def _index(k: Any) -> int:
    if isinstance(k, int):
        return k
    if isinstance(k, str) and k.isascii() and k.isdigit() and (k == "0" or k[0] != "0") and len(k) < 16:
        return int(k)
    return -1


def has(o: Any, k: Any) -> bool:
    if isinstance(o, dict):
        return k in o
    if isinstance(o, Obj):
        return k in o.__dict__
    if isinstance(o, (list, str)):
        return k == "length" or 0 <= _index(k) < len(o)
    return False


def get(o: Any, k: Any) -> Any:
    if isinstance(o, dict):
        return o.get(k)
    if isinstance(o, Obj):
        return o.__dict__.get(k)
    if isinstance(o, (list, str)):
        if k == "length":
            return len(o)
        i = _index(k)
        return o[i] if 0 <= i < len(o) else None
    return None


def setkey(o: Any, k: Any, v: Any) -> None:
    if isinstance(o, Obj):
        o.__dict__[k] = v
    else:
        o[k] = v


def delete(o: Any, k: Any) -> None:
    (o.__dict__ if isinstance(o, Obj) else o).pop(k, None)


def keys(o: Any) -> list[Any]:
    if isinstance(o, (list, str)):
        return [str(i) for i in range(len(o))]
    ks = list(o.__dict__ if isinstance(o, Obj) else o)
    # integer-like keys come first, in numeric order
    ints = [k for k in ks if _index(k) >= 0]
    if ints:
        ints.sort(key=_index)
        ks = ints + [k for k in ks if _index(k) < 0]
    return ks


# ---------------------------------------------------------------- input
class Rec(dict[str, Any]):
    """A caller's mapping: readable by key and by property."""

    def __getattr__(self, name: str) -> Any:
        if name.startswith("__"):
            raise AttributeError(name)
        return self.get(name)


NULL = Obj()  # a value that was given but is neither usable nor absent


def from_python(x: Any) -> Any:
    """Copy caller data into plain records, lists, strings and numbers.

    Tuples and sets become lists, bytes become text, dataclasses and simple
    objects become records, paths / dates / UUIDs / decimals become their text.
    Cycles are kept as cycles.
    """
    memo: dict[int, Any] = {}
    keep: list[Any] = []  # temporaries stay alive so an id is never reused

    def fields(v: Any) -> Any:
        if isinstance(v, Mapping):
            return v
        if dataclasses.is_dataclass(v) and not isinstance(v, type):
            return {f.name: getattr(v, f.name) for f in dataclasses.fields(v)}
        return getattr(v, "__dict__", {})

    def conv(v: Any) -> tuple[Any, Any]:
        """The converted value, and the children still to copy into it."""
        if v is None or isinstance(v, (bool, int, float)) and not isinstance(v, enum.Enum):
            return v, None
        if isinstance(v, enum.Enum):
            return conv(v.value)
        if isinstance(v, str):
            return (v if type(v) is str else str.__str__(v)), None
        if isinstance(v, (bytes, bytearray, memoryview)):
            return bytes(v).decode("utf-8", "replace"), None
        if id(v) in memo:
            return memo[id(v)], None
        if isinstance(v, (list, tuple, set, frozenset, JSSet)):
            new: Any = []
            memo[id(v)] = new
            return new, list(v)
        if isinstance(v, os.PathLike):
            return conv(os.fspath(v))
        record = isinstance(v, Mapping) or (dataclasses.is_dataclass(v) and not isinstance(v, type))
        if not record and (getattr(type(v), "__str__", None) is not object.__str__ or not hasattr(v, "__dict__")):
            return str(v), None
        new = Rec()
        memo[id(v)] = new
        return new, fields(v)

    top, kids = conv(x)
    stack = [(top, kids)] if kids is not None else []
    while stack:
        dst, src = stack.pop()
        keep.append(src)
        for k, v in src.items() if isinstance(dst, Rec) else enumerate(src):
            y, more = conv(v)
            if more is not None:
                stack.append((y, more))
            if isinstance(dst, Rec):
                dst[k if type(k) is str else s(conv(k)[0])] = y
            else:
                dst.append(y)
    return top


# ---------------------------------------------------------------- values
def is_num(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def num_eq(a: Any, b: Any) -> bool:
    return is_num(a) and bool(a == b)


def is_list(x: Any) -> bool:
    return isinstance(x, list)


def is_object(x: Any) -> bool:
    return isinstance(x, (dict, list, Obj, JSSet))


def typeof(x: Any) -> str:
    if x is None:
        return "undefined"
    if isinstance(x, bool):
        return "boolean"
    if isinstance(x, (int, float)):
        return "number"
    if isinstance(x, str):
        return "string"
    return "function" if callable(x) else "object"


def truthy(x: Any) -> bool:
    if x is None or x is False or x == "":
        return False
    if is_num(x):
        return bool(x != 0 and x == x)
    return True


def nv(x: Any, d: Any) -> Any:
    return d if x is None else x


def nn(x: Any, f: Callable[[], Any]) -> Any:
    return f() if x is None else x


def nz(x: Any) -> Any:
    return 0 if x is None or x != x else x


def _norm(f: float) -> Any:
    """Whole floats inside the exact range become ints (same value, same text)."""
    if f == f and abs(f) <= _MAX_SAFE and f == int(f):
        return int(f)
    return f


def s(x: Any) -> str:
    if isinstance(x, str):
        return x
    if x is None:
        return "undefined"
    if isinstance(x, bool):
        return "true" if x else "false"
    if isinstance(x, int) and abs(x) <= _MAX_SAFE:
        return str(x)
    if isinstance(x, (int, float)):
        return _num_str(float(x) if abs(x) < 1.7e308 or isinstance(x, float) else Infinity)
    if isinstance(x, list):
        return join(x, ",")
    return "[object Object]"


def _num_str(f: float) -> str:
    if f != f:
        return "NaN"
    if f in (Infinity, -Infinity):
        return "Infinity" if f > 0 else "-Infinity"
    if f == 0:
        return "0"
    sign = "-" if f < 0 else ""
    _, digits, exp = Decimal(repr(abs(f))).normalize().as_tuple()
    d = "".join(map(str, digits))
    n = len(d) + int(exp)
    k = len(d)
    if k <= n <= 21:
        return sign + d + "0" * (n - k)
    if 0 < n <= 21:
        return sign + d[:n] + "." + d[n:]
    if -6 < n <= 0:
        return sign + "0." + "0" * -n + d
    e = n - 1
    return sign + d[0] + ("." + d[1:] if k > 1 else "") + "e" + ("+" if e > 0 else "-") + str(abs(e))


def join(a: Any, sep: str) -> str:
    return sep.join("" if x is None else s(x) for x in a)


_DEC_RE = _re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*(?:[eE][+-]?[0-9]+)?|\.[0-9]+(?:[eE][+-]?[0-9]+)?)\Z")
_FLOAT_RE = _re.compile(r"[+-]?(?:Infinity|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)")


def number(x: Any) -> Any:
    if isinstance(x, bool):
        return int(x)
    if isinstance(x, (int, float)):
        return x
    if x is None:
        return NaN
    if not isinstance(x, str):
        return NaN
    t = x.strip(WS)
    if t == "":
        return 0
    if _DEC_RE.match(t):
        return int(t) if len(t) < 16 and t.isdigit() else _norm(float(t))
    p = t[:2].lower()
    if p in ("0x", "0b", "0o") and t[2:].isalnum() and t.isascii():
        try:
            return _norm(float(int(t[2:], {"0x": 16, "0b": 2, "0o": 8}[p])))
        except (ValueError, OverflowError):
            return NaN
    return {"Infinity": Infinity, "+Infinity": Infinity, "-Infinity": -Infinity}.get(t, NaN)


def parse_float(x: Any) -> Any:
    m = _FLOAT_RE.match(s(x).lstrip(WS))
    return NaN if m is None else _norm(float(m[0]))


def parse_int(x: Any, base: int = 10) -> Any:
    t = s(x).lstrip(WS)
    neg = t[:1] == "-"
    if t[:1] in ("+", "-"):
        t = t[1:]
    if base == 16 and t[:2].lower() == "0x":
        t = t[2:]
    n = 0
    k = 0
    for c in t:
        v = ord(c)
        v = v - 48 if 48 <= v <= 57 else (v | 32) - 87 if 65 <= v <= 90 or 97 <= v <= 122 else 99
        if v >= base:
            break
        k += 1
        if k <= 400:
            n = n * base + v
    if k == 0:
        return NaN
    if k > 400:
        return -Infinity if neg else Infinity
    if n > _MAX_SAFE:
        try:
            n = _norm(float(n))
        except OverflowError:
            n = Infinity  # type: ignore[assignment]
    return -n if neg else n


def is_finite(x: Any) -> bool:
    return is_num(x) and math.isfinite(x)


def is_int(x: Any) -> bool:
    return is_finite(x) and x == math.floor(x)


def is_safe_int(x: Any) -> bool:
    return is_int(x) and abs(x) <= _MAX_SAFE


def _whole(f: Callable[[Any], int], x: Any) -> Any:
    return f(x) if isinstance(x, int) or math.isfinite(x) else x


def floor(x: Any) -> Any:
    return _whole(math.floor, x)


def ceil(x: Any) -> Any:
    return _whole(math.ceil, x)


def trunc(x: Any) -> Any:
    return _whole(math.trunc, x)


def round_(x: Any) -> Any:
    return _whole(lambda v: math.floor(v + 0.5), x)


def log10(x: Any) -> Any:
    return math.log10(x) if x > 0 else (-Infinity if x == 0 else NaN)


def pow_(a: Any, b: Any) -> Any:
    try:
        return _norm(math.pow(a, b))
    except OverflowError:
        return Infinity


def div(a: Any, b: Any) -> Any:
    if b == 0:
        return NaN if a == 0 or a != a else (Infinity if a > 0 else -Infinity)
    return _norm(a / b)


def min_all(a: Any) -> Any:
    return min(a, default=Infinity)


def max_all(a: Any) -> Any:
    return max(a, default=-Infinity)


def to_base(n: Any, b: int) -> str:
    if b == 10:
        return s(n)
    n = int(n)
    if n == 0:
        return "0"
    d = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = ""
    m = abs(n)
    while m:
        m, r = divmod(m, b)
        out = d[r] + out
    return ("-" if n < 0 else "") + out


def to_fixed(n: Any, d: int = 0) -> str:
    if not math.isfinite(n) or abs(n) >= 1e21:
        return s(n)
    q = Decimal(n).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP)
    return format(abs(q) if q == 0 else q, "f")


def to_precision(n: Any, p: int) -> str:
    if not math.isfinite(n):
        return s(n)
    if n == 0:
        return "0" if p == 1 else "0." + "0" * (p - 1)
    dec = Decimal(n)
    e = dec.adjusted()
    q = dec.quantize(Decimal(1).scaleb(e - p + 1), rounding=ROUND_HALF_UP)
    if q.adjusted() != e:
        e = q.adjusted()
        q = q.quantize(Decimal(1).scaleb(e - p + 1), rounding=ROUND_HALF_UP)
    if -6 <= e < p:
        return format(q, "f")
    digits = "".join(map(str, q.as_tuple().digits))[:p]
    return ("-" if n < 0 else "") + digits[0] + ("." + digits[1:] if p > 1 else "") + ("e+" if e > 0 else "e-") + str(abs(e))


def _json_int(t: str) -> Any:
    return int(t) if len(t) < 16 else _norm(float(t))


def _json_const(t: str) -> Any:
    raise ValueError("Unexpected token " + t)


def json_parse(t: str) -> Any:
    return json.loads(t, parse_int=_json_int, parse_constant=_json_const)


# ---------------------------------------------------------------- strings
def cc(t: str, i: Any) -> Any:
    return ord(t[i]) if 0 <= i < len(t) else NaN


def cp(t: str, i: Any) -> Any:
    return ord(t[i]) if 0 <= i < len(t) else None


def ch(t: str, i: Any) -> str:
    return t[i] if 0 <= i < len(t) else ""


def from_code(*c: Any) -> str:
    return "".join(map(chr, c))


def find(t: str, sub: str, pos: Any = 0) -> int:
    return t.find(sub, max(pos, 0))


def rfind(t: str, sub: str, pos: Any) -> int:
    return t.rfind(sub, 0, max(pos, 0) + len(sub))


def split(t: Any, sep: Any, limit: Any = None) -> list[str]:
    a = list(t) if sep == "" else t.split(sep)
    return a if limit is None else a[:limit]


def normalize(t: str, form: Any = "NFC") -> str:
    return t if t.isascii() else unicodedata.normalize(form, t)


def pad_start(t: str, n: int, fill_: str = " ") -> str:
    k = n - len(t)
    return t if k <= 0 else (fill_ * k)[:k] + t


def decode_uri(t: str) -> str:
    """decodeURIComponent for a run of %XX escapes; raises on malformed UTF-8."""
    return bytes.fromhex(t.replace("%", "")).decode("utf-8")


# ---------------------------------------------------------------- arrays
def at(a: Any, i: Any) -> Any:
    return a[i] if 0 <= i < len(a) else None


def arr(x: Any) -> Any:
    return x if isinstance(x, list) else [x]


def pop(a: list[Any]) -> Any:
    return a.pop() if a else None


def shift(a: list[Any]) -> Any:
    return a.pop(0) if a else None


def index_of(a: list[Any], x: Any, pos: int = 0) -> int:
    try:
        return a.index(x, pos)
    except ValueError:
        return -1


def setidx(a: list[Any], i: Any, v: Any) -> None:
    if i < len(a):
        a[i] = v
    else:
        a.extend([None] * (i - len(a)))
        a.append(v)


def fill(a: list[Any], v: Any, i: int = 0, j: Any = None) -> list[Any]:
    e = len(a) if j is None else min(j, len(a))
    if e > i:
        a[i:e] = [v] * (e - i)
    return a


def splice(a: list[Any], i: int, n: int, *items: Any) -> list[Any]:
    cut = a[i : i + n]
    a[i : i + n] = items
    return cut


def reverse(a: list[Any]) -> list[Any]:
    a.reverse()
    return a


def sort(a: list[Any], f: Any = None) -> list[Any]:
    if f is None:
        a.sort(key=s)
    else:
        a.sort(key=functools.cmp_to_key(lambda x, y: int(nz(f(x, y)) > 0) - int(nz(f(x, y)) < 0)))
    return a


def reduce(a: Any, f: Any, *init: Any) -> Any:
    return functools.reduce(f, a, *init)


def for_each(a: Any, f: Any, n: int) -> None:
    for i, x in enumerate(a):
        if n > 1:
            f(x, i)
        else:
            f(x)


# ---------------------------------------------------------------- RegExp
@functools.cache
def ranges(name: str) -> list[tuple[int, int]]:
    out = []
    prev = 0
    for e in TABLES[name].split(" "):
        gap, _, ln = e.partition(".")
        a = prev + int(gap, 36)
        prev = a + (int(ln, 36) if ln else 0)
        out.append((a, prev))
    return out


_WS_RANGES = [(ord(c), ord(c)) for c in WS]
_DIGIT = [(48, 57)]
_WORD = [(48, 57), (65, 90), (95, 95), (97, 122)]
_LINE = [(10, 10), (13, 13), (0x2028, 0x2029)]


def _invert(rs: list[tuple[int, int]]) -> list[tuple[int, int]]:
    out = []
    p = 0
    for a, b in sorted(rs):
        if a > p:
            out.append((p, a - 1))
        p = max(p, b + 1)
    if p <= 0x10FFFF:
        out.append((p, 0x10FFFF))
    return out


def _lit(c: int) -> str:
    return chr(c) if chr(c).isalnum() or c in (32, 95) else (f"\\x{c:02x}" if c < 256 else f"\\u{c:04x}" if c < 65536 else f"\\U{c:08x}")


def _set(rs: list[tuple[int, int]], neg: bool = False) -> str:
    if not rs:
        return r"[\s\S]" if neg else r"(?!)"
    return "[" + ("^" if neg else "") + "".join(_lit(a) if a == b else _lit(a) + ("-" if b > a + 1 else "") + _lit(b) for a, b in rs) + "]"


def _cases(c: int, uni: bool) -> list[int]:
    """Characters JavaScript treats as equal to c under the i flag."""
    x = chr(c)
    if not x.isalpha():
        return [c]
    out = {c}
    for y in (x.lower(), x.upper()):
        if len(y) == 1 and (uni or not (c >= 128 > ord(y))):
            out.add(ord(y))
    if uni and out & {75, 107}:
        out.add(0x212A)
    if uni and out & {83, 115}:
        out.add(0x17F)
    return sorted(out)


class _Parser:
    """Translates a JavaScript pattern to Python's re syntax."""

    def __init__(self, src: str, flags: str) -> None:
        self.p = src
        self.i = 0
        self.ic = "i" in flags
        self.uni = "u" in flags
        self.m = "m" in flags
        self.dotall = "s" in flags

    def run(self) -> str:
        out = "|".join(self.emit(a) for a in self.alts())
        if self.i < len(self.p):
            raise ValueError("bad pattern " + self.p)
        return out

    # AST: ("c", text) | ("g", open, [alts]) | ("q", node, lo, hi, lazy)
    def alts(self) -> list[list[Any]]:
        res: list[list[Any]] = [[]]
        while self.i < len(self.p):
            c = self.p[self.i]
            if c == ")":
                break
            if c == "|":
                self.i += 1
                res.append([])
                continue
            node = self.atom()
            q = _re.compile(r"(?:([*+?])|\{(\d+)(,?)(\d*)\})(\??)").match(self.p, self.i)
            if q:
                self.i = q.end()
                if q[1]:
                    lo, hi = {"*": (0, None), "+": (1, None), "?": (0, 1)}[q[1]]
                else:
                    lo = int(q[2])
                    hi = lo if not q[3] else (int(q[4]) if q[4] else None)
                node = ("q", node, lo, hi, bool(q[5]))
            res[-1].append(node)
        return res

    def atom(self) -> Any:
        p = self.p
        c = p[self.i]
        if c == "(":
            m = _re.compile(r"\((?:\?(?:<([A-Za-z_]\w*)>|(<?[=!]|:)))?").match(p, self.i)
            assert m is not None
            self.i = m.end()
            kids = self.alts()
            self.i += 1
            return ("g", f"(?P<{m[1]}>" if m[1] else "(?" + m[2] if m[2] else "(", kids)
        self.i += 1
        if c == "[":
            return ("c", self.klass())
        if c == ".":
            return ("c", r"[\s\S]" if self.dotall else r"[^\n\r\u2028\u2029]")
        if c == "^":
            return ("z", r"(?:\A|(?<=[\n\r\u2028\u2029]))" if self.m else r"\A")
        if c == "$":
            return ("z", r"(?=[\n\r\u2028\u2029]|\Z)" if self.m else r"\Z")
        if c == "\\":
            e = p[self.i]
            if e in "bB":
                self.i += 1
                return ("z", "\\" + e)
            if e in "123456789":
                self.i += 1
                return ("c", f"(?:\\{e})")
            rs = self.escape()
            if isinstance(rs, int):
                return ("c", self.char(rs))
            if e in "dw" and not (self.uni and self.ic and e == "w"):
                return ("c", "\\" + e)
            if e in "DW" and not (self.uni and self.ic and e == "W"):
                return ("c", "\\" + e)
            if e in "wW":
                return ("c", "[" + ("^" if e == "W" else "") + r"\w\u017f\u212a]")
            return ("c", "(?-i:" + _set(rs) + ")" if self.ic else _set(rs))
        return ("c", self.char(ord(c)))

    def char(self, c: int) -> str:
        if self.ic:
            cs = _cases(c, self.uni)
            if len(cs) > 1 and (c > 127 or len(cs) > 2):
                return _set([(x, x) for x in cs])
        x = chr(c)
        return x if x.isalnum() or c in (32, 95) else _lit(c)

    def escape(self) -> Any:
        """After a backslash: an int (one character) or a list of ranges."""
        p = self.p
        e = p[self.i]
        self.i += 1
        if e == "d":
            return _DIGIT
        if e == "D":
            return _invert(_DIGIT)
        if e == "w":
            return _WORD
        if e == "W":
            return _invert(_WORD)
        if e == "s":
            return _WS_RANGES
        if e == "S":
            return _invert(_WS_RANGES)
        if e in "pP" and self.uni:
            j = p.index("}", self.i)
            nm = p[self.i + 1 : j]
            self.i = j + 1
            rs = ranges(nm)
            return rs if e == "p" else _invert(rs)
        if e == "u" and p[self.i : self.i + 1] == "{":
            j = p.index("}", self.i)
            v = int(p[self.i + 1 : j], 16)
            self.i = j + 1
            return v
        if e == "u":
            v = int(p[self.i : self.i + 4], 16)
            self.i += 4
            return v
        if e == "x":
            v = int(p[self.i : self.i + 2], 16)
            self.i += 2
            return v
        return {"n": 10, "r": 13, "t": 9, "f": 12, "v": 11, "0": 0}.get(e, ord(e))

    def klass(self) -> str:
        p = self.p
        neg = p[self.i] == "^"
        if neg:
            self.i += 1
        rs: list[tuple[int, int]] = []
        big = False
        while p[self.i] != "]":
            a = self.one()
            if isinstance(a, list):
                big = big or len(a) > 40
                rs += a
                continue
            if p[self.i] == "-" and p[self.i + 1] != "]":
                self.i += 1
                b = self.one()
                if isinstance(b, list):
                    rs += [(a, a), (45, 45)] + b
                    continue
                # without the u flag a range over all surrogates covers every astral character
                rs.append((a, 0x10FFFF if not self.uni and a <= 0xD800 and b == 0xFFFF else b))
            else:
                rs.append((a, a))
        self.i += 1
        if self.ic:
            extra = set()
            for a, b in rs:
                if b - a < 2000:
                    for c in range(a, b + 1):
                        extra.update(_cases(c, self.uni))
            rs += [(c, c) for c in extra]
        merged: list[tuple[int, int]] = []
        for a, b in sorted(rs):
            if merged and a <= merged[-1][1] + 1:
                merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
            else:
                merged.append((a, b))
        t = _set(merged, neg)
        return "(?-i:" + t + ")" if self.ic and t[0] == "[" else t

    def one(self) -> Any:
        c = self.p[self.i]
        self.i += 1
        if c != "\\":
            return ord(c)
        if self.p[self.i] == "b":
            self.i += 1
            return 8
        return self.escape()

    def emit(self, seq: list[Any]) -> str:
        return "".join(self.node(n) for n in seq)

    def node(self, n: Any) -> str:
        if n[0] in "cz":
            return str(n[1])
        if n[0] == "q":
            _, k, lo, hi, lazy = n
            q = {(0, None): "*", (1, None): "+", (0, 1): "?"}.get((lo, hi)) or ("{" + str(lo) + ("" if lo == hi else "," if hi is None else f",{hi}") + "}")
            return self.node(k) + q + ("?" if lazy else "")
        _, op, alts = n
        if op in ("(?<=", "(?<!"):
            by: dict[int, list[str]] = {}
            for v in self.variants(alts):
                by.setdefault(sum(w for _, w in v), []).append("".join(t for t, _ in v))
            parts = [op + "|".join(dict.fromkeys(ts)) + ")" for _, ts in sorted(by.items())]
            return "".join(parts) if op == "(?<!" or len(parts) == 1 else "(?:" + "|".join(parts) + ")"
        return str(op) + "|".join(self.emit(a) for a in alts) + ")"

    def variants(self, alts: list[list[Any]]) -> list[list[tuple[str, int]]]:
        """Fixed-width spellings of a look-behind body: Python needs one width each."""
        out: list[list[tuple[str, int]]] = []
        for seq in alts:
            cur: list[list[tuple[str, int]]] = [[]]
            for n in seq:
                if n[0] == "c":
                    opts = [[(str(n[1]), 1)]]
                elif n[0] == "z":
                    opts = [[(str(n[1]), 0)]]
                elif n[0] == "g":
                    opts = [[(self.node(n), 0)]] if n[1] in ("(?=", "(?!", "(?<=", "(?<!") else self.variants(n[2])
                else:
                    _, k, lo, hi, _lazy = n
                    if hi is None:
                        raise ValueError("unbounded look-behind " + self.p)
                    if k[0] == "c":
                        opts = [[(str(k[1]) + "{" + str(r) + "}", r)] if r else [] for r in range(lo, hi + 1)]
                    else:
                        base = self.variants([[k]])
                        opts = []
                        for r in range(lo, hi + 1):
                            reps: list[list[tuple[str, int]]] = [[]]
                            for _ in range(r):
                                reps = [x + y for x in reps for y in base]
                            opts += reps
                cur = [x + y for x in cur for y in opts]
                if len(cur) > 5000:
                    raise ValueError("look-behind too large " + self.p)
            out += cur
        return out


@functools.lru_cache(maxsize=4096)
def _compile(src: str, flags: str) -> _re.Pattern[str]:
    f = _re.ASCII | (_re.IGNORECASE if "i" in flags else 0)
    return _re.compile(_Parser(src, flags).run(), f)


_DOLLAR = _re.compile(r"\$([$&]|\d\d?|<[^>]*>)")


class RegExp:
    """A JavaScript RegExp. Compiled on first use."""

    __slots__ = ("source", "flags", "g", "y", "lastIndex", "_p")

    def __init__(self, source: str, flags: str) -> None:
        self.source = source
        self.flags = flags
        self.g = "g" in flags
        self.y = "y" in flags
        self.lastIndex = 0
        self._p: Any = None

    def fresh(self) -> RegExp:
        r = RegExp(self.source, self.flags)
        r._p = self._p or self.pat()
        return r

    def pat(self) -> _re.Pattern[str]:
        p: _re.Pattern[str] = self._p or _compile(self.source, self.flags)
        self._p = p
        return p

    def exec(self, t: str) -> Any:
        p = self._p or self.pat()
        if not (self.g or self.y):
            return p.search(t)
        if self.lastIndex > len(t):
            self.lastIndex = 0
            return None
        m = p.match(t, self.lastIndex) if self.y else p.search(t, self.lastIndex)
        self.lastIndex = m.end() if m else 0
        return m

    def test(self, t: str) -> bool:
        if not (self.g or self.y):
            return (self._p or self.pat()).search(t) is not None
        return self.exec(t) is not None

    def match(self, t: str) -> Any:
        if not self.g:
            return self.exec(t)
        return [m[0] for m in self.pat().finditer(t)] or None

    def match_all(self, t: str) -> Iterator[Any]:
        return self.pat().finditer(t)

    def search(self, t: str) -> int:
        m = self.pat().search(t)
        return -1 if m is None else m.start()

    def split(self, t: str) -> list[Any]:
        if t == "":
            return [] if self.pat().match("") else [""]
        out: list[Any] = []
        p = 0
        for m in self.pat().finditer(t):
            if m.start() >= len(t):
                break
            if m.end() == p:
                continue
            out.append(t[p : m.start()])
            out.extend(m.groups())
            p = m.end()
        out.append(t[p:])
        return out

    def replace(self, t: str, to: str) -> str:
        n = 0 if self.g else 1
        if "$" not in to:
            return self.pat().sub(lambda _m: to, t, count=n)

        def one(m: Any) -> str:
            def ref(d: Any) -> str:
                k = d[1]
                if k == "$":
                    return "$"
                if k == "&":
                    return str(m[0])
                if k[0] == "<":
                    return m[k[1:-1]] or ""
                top = len(m.groups())
                if 1 <= int(k) <= top:
                    return m[int(k)] or ""
                if len(k) == 2 and 1 <= int(k[0]) <= top:
                    return str(m[int(k[0])] or "") + str(k[1])
                return str(d[0])

            return _DOLLAR.sub(ref, to)

        return self.pat().sub(one, t, count=n)

    def replace_fn(self, t: str, f: Any, n: int) -> str:
        def one(m: Any) -> str:
            if n <= 1:
                return s(f(m[0]) if n else f())
            a = [m[0], *m.groups(), m.start(), t]
            return s(f(*a[:n]))

        return self.pat().sub(one, t, count=0 if self.g else 1)


def re(source: str, flags: str = "") -> RegExp:
    return RegExp(source, flags)


# ---------------------------------------------------------------- hosts
_BAD_HOST = _re.compile(r"[\x00-\x20\"#%/:<>?@\[\\\]^`{|}\x7f]")
_IGNORED = _re.compile("[\xad\u200b\u2060\ufeff\ufe00-\ufe0f\u034f\u180b-\u180d\u180f]")


def ascii_host(host: str) -> str:
    """An internationalised host in its ASCII (punycode) form; raises when invalid."""
    h = _re.sub("[\u3002\uff0e\uff61]", ".", _IGNORED.sub("", host))
    h = unicodedata.normalize("NFKC", unicodedata.normalize("NFKC", h).replace("\u1e9e", "\xdf").lower())
    if h == "" or _BAD_HOST.search(h):
        raise ValueError("invalid host")
    out = []
    for lab in h.split("."):
        if lab.isascii():
            out.append(lab)
            continue
        if unicodedata.category(lab[0])[0] == "M" or any(unicodedata.category(c) in ("Cn", "Co", "Cc", "Cs") for c in lab):
            raise ValueError("invalid host")
        out.append("xn--" + lab.encode("punycode").decode("ascii"))
    return ".".join(out)

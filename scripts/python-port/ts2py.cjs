// Translates the TypeScript source of a validator into the Python port.
// Usage: node ts2py.cjs <repo> <pyPackageDir> <config.json>
// The output depends on `_js.py`, a small runtime with JavaScript string,
// number and RegExp semantics. Do not edit the generated files.
const path = require('path'), fs = require('fs')
const [repo, outDir, cfgPath] = process.argv.slice(2)
const ts = require(path.resolve(repo, 'node_modules/typescript'))
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
const files = cfg.modules.map(m => path.resolve(repo, 'src', m.ts + '.ts'))
const prog = ts.createProgram(files, { target: 99, module: 199, moduleResolution: 99, strict: true, types: [], noEmit: true })
const ck = prog.getTypeChecker()
const K = ts.SyntaxKind
const PYMOD = Object.fromEntries(cfg.modules.map(m => [m.ts, m.py]))
const RESERVED = new Set(('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case type ' +
  'len str list set min max range id sorted any all ord chr int float next sum map filter abs print dict isinstance enumerate js Any annotations object tuple bool iter zip bytes hash repr round reversed dir vars input format open pow hex super self').split(' '))
const attr = n => (RESERVED.has(n) && /^(False|None|True|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield)$/.test(n) ? n + '_' : n)
const warns = []
const pystr = s => {
  let o = '"'
  for (const c of s) {
    const p = c.codePointAt(0)
    if (c === '"') o += '\\"'; else if (c === '\\') o += '\\\\'; else if (c === '\n') o += '\\n'; else if (c === '\r') o += '\\r'; else if (c === '\t') o += '\\t'
    else if (p < 32 || (p >= 127 && p < 160)) o += '\\x' + p.toString(16).padStart(2, '0')
    else if (p > 126 && p <= 0xffff) o += '\\u' + p.toString(16).padStart(4, '0')
    else if (p > 0xffff) o += '\\U' + p.toString(16).padStart(8, '0')
    else o += c
  }
  return o + '"'
}
// ---------------------------------------------------------------- types
function kindT(t) {
  t = ck.getNonNullableType(t)
  if (t.flags & ts.TypeFlags.TypeParameter) { const c = ck.getBaseConstraintOfType(t); return c ? kindT(c) : 'unknown' }
  if (t.isUnion()) { const ks = new Set(t.types.map(kindT)); ks.delete('null'); return ks.size === 1 ? [...ks][0] : 'union:' + [...ks].sort().join('|') }
  if (t.isIntersection()) { const ks = new Set(t.types.map(kindT)); return ks.size === 1 ? [...ks][0] : ks.has('string') ? 'string' : ks.has('array') ? 'array' : 'obj' }
  const f = t.flags, F = ts.TypeFlags
  if (f & (F.StringLike)) return 'string'
  if (f & (F.NumberLike)) return 'number'
  if (f & (F.BooleanLike)) return 'boolean'
  if (f & (F.Null | F.Undefined | F.Void | F.Never)) return 'null'
  if (f & (F.Unknown | F.Any)) return 'unknown'
  if (ck.isTupleType(t) || ck.isArrayType(t)) return 'array'
  const s = t.getSymbol() && t.getSymbol().name
  if (s === 'RegExpExecArray' || s === 'RegExpMatchArray') return 'match'
  if (s === 'Set' || s === 'ReadonlySet') return 'set'
  if (s === 'Map' || s === 'ReadonlyMap') return 'map'
  if (s === 'WeakMap') return 'weakmap'
  if (s === 'RegExp') return 'regexp'
  if (s === 'Uint8Array') return 'array'
  if (t.getCallSignatures().length) return 'func'
  if (ck.getIndexInfoOfType(t, ts.IndexKind.String)) return 'dict'
  return 'obj'
}
const unparen = n => { while (ts.isParenthesizedExpression(n)) n = n.expression; return n }
const core = n => { while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) n = n.expression; return n }
const kind = n => { n = unparen(n); return kindT(ck.getTypeAtLocation(n)) }
const isNullish = n => { n = core(n); return n.kind === K.NullKeyword || (ts.isIdentifier(n) && n.text === 'undefined') || ts.isVoidExpression(n) }
const REFK = new Set(['array', 'set', 'map', 'weakmap', 'regexp', 'match', 'obj', 'dict', 'func'])
const isRef = k => k.startsWith('union:') ? k.slice(6).split('|').every(x => REFK.has(x)) : REFK.has(k)
const truthyIsNotNone = k => isRef(k)

class Mod {
  constructor(sf, m) {
    this.sf = sf; this.m = m; this.out = []; this.ind = 0; this.pre = []; this.names = new Map(); this.fnNo = 0; this.reNo = 0; this.res = []
    this.scopes = [{ node: sf, used: new Set(RESERVED), nonlocal: new Set(), syms: new Map() }]
    this.modNames = new Set()
  }
  get scope() { return this.scopes[this.scopes.length - 1] }
  w(s) { this.out.push('    '.repeat(this.ind) + s) }
  err(n, msg) { if (process.env.COLLECT) { const { line } = this.sf.getLineAndCharacterOfPosition(n.getStart()); console.log(`ERR ${this.m.ts}.ts:${line + 1}: ${msg}: ${n.getText().slice(0, 100)}`); return 'ERR' } const { line } = this.sf.getLineAndCharacterOfPosition(n.getStart()); throw new Error(`${this.m.ts}.ts:${line + 1}: ${msg}: ${n.getText().slice(0, 100)}`) }
  // ---- names
  symOf(id) {
    let s = ck.getSymbolAtLocation(id)
    if (s && id.parent && ts.isShorthandPropertyAssignment(id.parent)) s = ck.getShorthandAssignmentValueSymbol(id.parent) || s
    if (s && s.flags & ts.SymbolFlags.Alias) s = ck.getAliasedSymbol(s)
    return s
  }
  declare(id) {
    const s = this.symOf(id); const base = id.text
    if (this.names.has(s)) return this.names.get(s)
    let name = RESERVED.has(base) ? base + '_' : base
    const block = blockOf(id)
    const clash = nm => {
      if (this.scopes.length > 1 && this.modNames.has(nm)) return true
      for (let i = 0; i < this.scopes.length; i++) {
        const prev = this.scopes[i].syms.get(nm)
        if (!prev) continue
        if (i < this.scopes.length - 1) { if (i > 0) return true; continue }
        for (const b of prev) if (b.sym !== s && (isAnc(b.block, block) || isAnc(block, b.block))) return true
      }
      return false
    }
    let nm = name, k = 2
    while (clash(nm)) nm = `${name}_${k++}`.replace(/__/g, '_')
    const l = this.scope.syms.get(nm) || []; l.push({ sym: s, block }); this.scope.syms.set(nm, l)
    this.names.set(s, nm); this.scopeOfSym = this.scopeOfSym || new Map(); this.scopeOfSym.set(s, this.scope)
    return nm
  }
  ref(id) {
    const t = id.text
    if (t === 'undefined') return 'None'
    if (t === 'NaN') return 'js.NaN'
    if (t === 'Infinity') return 'js.Infinity'
    const s = this.symOf(id)
    if (this.names.has(s)) return this.names.get(s)
    const d = s && s.declarations && s.declarations[0]
    if (d && d.getSourceFile() !== this.sf && !prog.isSourceFileDefaultLibrary(d.getSourceFile())) {
      const mod = path.basename(d.getSourceFile().fileName, '.ts'); this.imports = this.imports || {}; (this.imports[mod] = this.imports[mod] || new Set()).add(modName(s.name)); return modName(s.name)
    }
    if (d && d.getSourceFile() === this.sf) return modName(t)
    this.err(id, 'unresolved identifier')
  }
  assignTarget(id) { // records nonlocal/global
    const nm = this.ref(id), s = this.symOf(id)
    const own = this.scopeOfSym && this.scopeOfSym.get(s)
    if (own !== this.scope && !this.scope.lambda) {
      const g = !own || own === this.scopes[0]
      if (this.scopes.length > 1) this.scope.nonlocal.add((g ? 'global ' : 'nonlocal ') + nm)
    }
    return nm
  }
  // ---- conditions
  cond(n) {
    n = unparen(n)
    if (ts.isPrefixUnaryExpression(n) && n.operator === K.ExclamationToken) { const o = unparen(n.operand); const k = kind(o); if (isLogical(o) || !truthyIsNotNone(k)) return `(not ${this.cond(o)})`; return `(${this.ex(o)} is None)` }
    if (ts.isBinaryExpression(n) && (n.operatorToken.kind === K.AmpersandAmpersandToken || n.operatorToken.kind === K.BarBarToken))
      return `(${this.cond(n.left)} ${n.operatorToken.kind === K.BarBarToken ? 'or' : 'and'} ${this.cond(n.right)})`
    const k = kind(n)
    if (truthyIsNotNone(k)) return `(${this.ex(n)} is not None)`
    if (k.startsWith('union:') || k === 'unknown') return `js.truthy(${this.ex(n)})`
    return this.ex(n)
  }
  strip(s) { // drop one redundant outer paren pair
    if (s[0] !== '(' || s[s.length - 1] !== ')') return s
    let d = 0, q = null
    for (let i = 0; i < s.length; i++) {
      const c = s[i]
      if (q) { if (c === '\\') i++; else if (c === q) q = null; continue }
      if (c === '"') { q = c; continue }
      if (c === '(') d++; else if (c === ')') { d--; if (d === 0 && i < s.length - 1) return s }
    }
    const r = s.slice(1, -1); return /:=/.test(r) || /^\s*$/.test(r) || topComma(r) || / for /.test(r) ? s : r
  }
  ex0(n) { return this.strip(this.ex(n)) }
  str(n) { // as JS string
    const c = core(n)
    if (ts.isStringLiteral(c) || ts.isNoSubstitutionTemplateLiteral(c)) return pystr(c.text)
    const t = ck.getTypeAtLocation(n)
    return kindT(t) === 'string' && ck.getNonNullableType(t) === t ? this.ex(n) : `js.s(${this.ex0(n)})`
  }
  ex(n) {
    switch (n.kind) {
      case K.ParenthesizedExpression: return this.ex(n.expression)
      case K.AsExpression: case K.NonNullExpression: case K.SatisfiesExpression: return this.ex(n.expression)
      case K.Identifier: return this.ref(n)
      case K.StringLiteral: case K.NoSubstitutionTemplateLiteral: return pystr(n.text)
      case K.NumericLiteral: return n.getText().replace(/^(\d+)e/, '$1e')
      case K.TrueKeyword: return 'True'
      case K.FalseKeyword: return 'False'
      case K.NullKeyword: return 'None'
      case K.VoidExpression: return 'None'
      case K.ThisKeyword: return 'self'
      case K.RegularExpressionLiteral: return this.regex(n)
      case K.TemplateExpression: {
        const parts = []; if (n.head.text) parts.push(pystr(n.head.text))
        for (const s of n.templateSpans) { parts.push(this.str(s.expression)); if (s.literal.text) parts.push(pystr(s.literal.text)) }
        return parts.length === 1 ? parts[0] : `(${parts.join(' + ')})`
      }
      case K.ArrayLiteralExpression: return '[' + n.elements.map(e => ts.isSpreadElement(e) ? '*' + this.iter(e.expression) : this.ex0(e)).join(', ') + ']'
      case K.ObjectLiteralExpression: return this.objlit(n)
      case K.ConditionalExpression: return `(${this.ex(n.whenTrue)} if ${this.strip(this.cond(n.condition))} else ${this.ex(n.whenFalse)})`
      case K.PrefixUnaryExpression: return this.prefix(n)
      case K.PostfixUnaryExpression: { const id = core(n.operand); const op = n.operator === K.PlusPlusToken ? '+' : '-', un = op === '+' ? '-' : '+'; if (!ts.isIdentifier(id)) this.err(n, 'postfix target'); const nm = this.assignTarget(id); return `((${nm} := ${nm} ${op} 1) ${un} 1)` }
      case K.BinaryExpression: return this.bin(n)
      case K.PropertyAccessExpression: return this.prop(n)
      case K.ElementAccessExpression: return this.elem(n)
      case K.CallExpression: return this.call(n)
      case K.NewExpression: return this.newx(n)
      case K.ArrowFunction: case K.FunctionExpression: return this.arrow(n)
      case K.TypeOfExpression: return `js.typeof(${this.ex(n.expression)})`
    }
    this.err(n, 'unsupported expression ' + K[n.kind])
  }
  regex(n) {
    const t = n.text, i = t.lastIndexOf('/'), src = t.slice(1, i), fl = t.slice(i + 1)
    const lit = `js.re(${pystr(src)}, "${fl}")`
    if (this.scopes.length === 1) return lit
    let nm = `_RE_${this.res.length + 1}`; const f = this.res.find(r => r.lit === lit); if (f) nm = f.nm; else this.res.push({ nm, lit })
    const p = n.parent
    return /[gy]/.test(fl) && !(ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && ['replace', 'matchAll', 'match', 'split', 'search'].includes(p.expression.name.text)) ? `${nm}.fresh()` : nm
  }
  objlit(n) {
    const ct = ck.getContextualType(n) || ck.getTypeAtLocation(n); const nt = ck.getNonNullableType(ct)
    const isDict = kindT(nt) === 'dict'
    const items = [], spreads = []
    for (const p of n.properties) {
      if (ts.isSpreadAssignment(p)) { if (items.length) { if (isDict) this.err(n, 'dict spread'); spreads.push(`js.Obj(${items.splice(0).map(([k, v]) => `${attr(k)}=${v}`).join(', ')})`) } spreads.push(this.ex0(p.expression)); continue }
      let key, val
      if (ts.isShorthandPropertyAssignment(p)) { key = p.name.text; val = this.ref(p.name) }
      else if (ts.isMethodDeclaration(p)) { key = p.name.text; val = this.def(p, `_${p.name.text}`) }
      else { if (ts.isComputedPropertyName(p.name)) this.err(p, 'computed'); key = p.name.text; val = this.ex0(p.initializer) }
      items.push([key, val])
    }
    if (isDict) { if (spreads.length) this.err(n, 'dict spread'); return '{' + items.map(([k, v]) => `${pystr(k)}: ${v}`).join(', ') + '}' }
    const kw = items.map(([k, v]) => `${attr(k)}=${v}`).join(', ')
    return spreads.length ? `js.merge([${spreads.join(', ')}]${kw ? ', ' + kw : ''})` : `js.Obj(${kw})`
  }
  prefix(n) {
    if (n.operator === K.ExclamationToken) return this.cond(n)
    if (n.operator === K.MinusToken) return `(-${this.ex(n.operand)})`
    if (n.operator === K.PlusToken) return `js.number(${this.ex(n.operand)})`
    if (n.operator === K.PlusPlusToken || n.operator === K.MinusMinusToken) { const nm = this.assignTarget(core(n.operand)); return `(${nm} := ${nm} ${n.operator === K.PlusPlusToken ? '+' : '-'} 1)` }
    this.err(n, 'prefix')
  }
  eq(n, neg) {
    let l = n.left, r = n.right
    if (isNullish(l)) [l, r] = [r, l]
    if (isNullish(r)) return `(${this.ex(l)} is ${neg ? 'not ' : ''}None)`
    const lc = core(l), rc = core(r)
    if (ts.isTypeOfExpression(lc) && ts.isStringLiteral(rc)) {
      const e = this.ex0(lc.expression)
      const m = { string: `isinstance(${e}, str)`, number: `js.is_num(${e})`, boolean: `isinstance(${e}, bool)`, object: `js.is_object(${e})`, function: `callable(${e})`, undefined: `(${e} is None)`, bigint: 'False' }[rc.text]
      if (!m) this.err(n, 'typeof')
      return neg ? `(not ${m})` : m
    }
    for (const [a, b] of [[l, rc], [r, lc]]) if (b.kind === K.TrueKeyword || b.kind === K.FalseKeyword) return `(${this.ex(a)} is ${neg ? 'not ' : ''}${b.kind === K.TrueKeyword ? 'True' : 'False'})`
    // x.indexOf(y) === -1
    const kl = kind(l), kr = kind(r)
    const io = this.idx(l, neg ? '!==' : '===', r); if (io) return io
    const prim = k => k === 'string' || k === 'number' || k === 'boolean'
    if (!prim(kl) && !prim(kr)) return `(${this.ex(l)} is ${neg ? 'not ' : ''}${this.ex(r)})`
    if (kl === 'unknown' && kr === 'number') return `${neg ? '(not ' : ''}js.num_eq(${this.ex0(l)}, ${this.ex0(r)})${neg ? ')' : ''}`
    return `(${this.ex(l)} ${neg ? '!=' : '=='} ${this.ex(r)})`
  }
  idx(l, op, r) {
    l = unparen(l); const rt = core(r).getText()
    if (!(ts.isCallExpression(l) && ts.isPropertyAccessExpression(l.expression) && l.expression.name.text === 'indexOf' && l.arguments.length === 1)) return null
    const has = (op === '>=' && rt === '0') || ((op === '!==' || op === '>') && rt === '-1'), no = (op === '<' && rt === '0') || (op === '===' && rt === '-1')
    if (!has && !no) return null
    return `(${this.ex(l.arguments[0])} ${no ? 'not ' : ''}in ${this.ex(l.expression.expression)})`
  }
  bin(n) {
    const o = n.operatorToken.kind
    if (o === K.EqualsEqualsEqualsToken) return this.eq(n, false)
    if (o === K.ExclamationEqualsEqualsToken) return this.eq(n, true)
    if (o === K.AmpersandAmpersandToken) { return kind(n) === 'boolean' && kind(n.left) === 'boolean' ? this.cond(n) : `(${this.ex(n.right)} if ${this.cond(n.left)} else ${this.ex(n.left)})` }
    if (o === K.BarBarToken) {
      const k = kind(n.left)
      if (kind(n) === 'boolean') return this.cond(n)
      if (truthyIsNotNone(k)) return `js.nn(${this.ex0(n.left)}, lambda: ${this.ex0(n.right)})`
      if (k === 'number') return `(js.nz(${this.ex0(n.left)}) or ${this.ex(n.right)})`
      return `(${this.ex(n.left)} or ${this.ex(n.right)})`
    }
    if (o === K.QuestionQuestionToken) {
      const l = core(n.left), r = this.ex(n.right), simple = ts.isIdentifier(l) || (ts.isPropertyAccessExpression(l) && ts.isIdentifier(l.expression))
      if (simple) { const e = this.ex(l); return `(${e} if ${e} is not None else ${r})` }
      return /^("[^"]*"|-?\d+|None|\[\]|True|False|\w+)$/.test(r) ? `js.nv(${this.ex0(n.left)}, ${r})` : `js.nn(${this.ex0(n.left)}, lambda: ${this.strip(r)})`
    }
    if (o === K.EqualsToken) return this.assignExpr(n)
    if (o === K.QuestionQuestionEqualsToken) { const t = this.assignTarget(core(n.left)); return `(${t} := ${t} if ${t} is not None else ${this.ex(n.right)})` }
    if (o === K.InKeyword) return `js.has(${this.ex0(n.right)}, ${this.ex0(n.left)})`
    if (o === K.InstanceOfKeyword) { const r = n.right.getText(); return r === 'Set' ? `isinstance(${this.ex0(n.left)}, (set, frozenset, js.JSSet))` : `isinstance(${this.ex0(n.left)}, ${this.ref(n.right)})` }
    if (o === K.PlusToken) {
      if (kind(n) === 'string') return `(${this.str(n.left)} + ${this.str(n.right)})`
      return `(${this.ex(n.left)} + ${this.ex(n.right)})`
    }
    const T = { [K.MinusToken]: '-', [K.AsteriskToken]: '*', [K.LessThanToken]: '<', [K.LessThanEqualsToken]: '<=', [K.GreaterThanToken]: '>', [K.GreaterThanEqualsToken]: '>=', [K.PercentToken]: '%', [K.AmpersandToken]: '&', [K.BarToken]: '|', [K.LessThanLessThanToken]: '<<', [K.GreaterThanGreaterThanToken]: '>>', [K.AsteriskAsteriskToken]: '**' }
    if (o === K.SlashToken) return `js.div(${this.ex0(n.left)}, ${this.ex0(n.right)})`
    if (!T[o]) this.err(n, 'binary ' + K[o])
    const io = this.idx(n.left, T[o], n.right); if (io) return io
    return `(${this.ex(n.left)} ${T[o]} ${this.ex(n.right)})`
  }
  assignExpr(n) {
    const l = core(n.left)
    if (ts.isIdentifier(l)) return `(${this.assignTarget(l)} := ${this.ex0(n.right)})`
    this.err(n, 'assignment expression target')
  }
  prop(n) {
    const o = n.expression, nm = n.name.text
    if (ts.isIdentifier(o) && o.text === 'Number') return { MAX_SAFE_INTEGER: '9007199254740991', EPSILON: '2.220446049250313e-16', NaN: 'js.NaN' }[nm] || this.err(n, 'Number.*')
    const k = kind(o); let e
    if (n.questionDotToken) { e = this.ex(o); const inner = k === 'match' && nm === 'index' ? `${e}.start()` : nm === 'length' ? `len(${e})` : `${e}.${attr(nm)}`; return `(None if ${e} is None else ${inner})` }
    e = this.ex(o)
    if (nm === 'length' && (k === 'string' || k === 'array' || k === 'match' || /^union:/.test(k))) return `len(${this.strip(e)})`
    if (k === 'match' && nm === 'index') return `${e}.start()`
    if (nm === 'size') return `len(${e})`
    if (k === 'dict') { return `js.get(${e}, ${pystr(nm)})` }
    if (k === 'unknown') return `js.get(${e}, ${pystr(nm)})`
    return `${e}.${attr(nm)}`
  }
  elem(n) {
    const k = kind(n.expression), e = this.ex(n.expression), a = this.ex0(n.argumentExpression)
    if (k === 'dict' || k === 'obj' || k === 'unknown') return `js.get(${e}, ${a})`
    if (k === 'match') return `${e}[${a}]`
    const p = n.parent, sure = ts.isNonNullExpression(p) || ts.isAsExpression(p) || /^\d+$/.test(a) && ck.isTupleType(ck.getNonNullableType(ck.getTypeAtLocation(n.expression)))
    if (sure && !/ - /.test(a)) return `${e}[${a}]`
    return `js.at(${this.strip(e)}, ${a})`
  }
  // ---- iteration
  iter(n) { const k = kind(n); const e = this.ex(n); return k === 'map' ? `${e}.items()` : e }
  bindPat(nm) { // comprehension / for target
    if (!this.scope.lambda) for (const e of ts.isIdentifier(nm) ? [{ name: nm }] : nm.elements) if (e.name) (this.scope.bound || (this.scope.bound = new Set())).add(this.declare(e.name))
    if (ts.isIdentifier(nm)) return this.declare(nm)
    if (ts.isArrayBindingPattern(nm)) return '(' + nm.elements.map(e => ts.isOmittedExpression(e) ? '_' : this.declare(e.name)).join(', ') + ', *_)'
    return null
  }
  hasAssign(n) { let r = false; const v = x => { if (r) return; if ((ts.isBinaryExpression(x) && x.operatorToken.kind >= K.FirstAssignment && x.operatorToken.kind <= K.LastAssignment) || ts.isPostfixUnaryExpression(x) || (ts.isPrefixUnaryExpression(x) && (x.operator === K.PlusPlusToken || x.operator === K.MinusMinusToken))) { r = true; return } ts.forEachChild(x, v) }; v(n); return r }
  /** inline(fn, src, make): comprehension over `src` when fn is a simple arrow */
  comp(fn, src, make) {
    fn = core(fn)
    if (!ts.isArrowFunction(fn) || ts.isBlock(fn.body) || this.hasAssign(fn.body) || fn.parameters.some(p => ts.isObjectBindingPattern(p.name) || p.initializer)) {
      const f = this.ex0(fn), np = ts.isArrowFunction(fn) ? fn.parameters.length : 1
      return np > 1 ? make('_x', `enumerate(${src})`, `${f}(_x, _i)`, '_i, _x', f, fn) : make('_x', src, `${f}(_x)`, '_x', f, fn)
    }
    const pre0 = this.pre.length
    this.scopes.push({ node: fn, used: new Set(), nonlocal: new Set(), syms: new Map(), lambda: true })
    const x = fn.parameters[0] ? this.bindPat(fn.parameters[0].name) : '_'
    const i = fn.parameters[1] ? this.bindPat(fn.parameters[1].name) : null
    const body = b => b
    const r = make(x, i ? `enumerate(${src})` : src, null, i ? `${i}, ${x}` : x, null, fn, body)
    this.scopes.pop()
    if (this.pre.length !== pre0) { this.pre.length = pre0; this.err(fn, 'nested def in comprehension') }
    return r
  }
  arrow(n) {
    if (!ts.isBlock(n.body) && !this.hasAssign(n.body) && n.parameters.every(p => ts.isIdentifier(p.name) && !p.initializer) && !hasBlockFn(n.body)) {
      this.scopes.push({ node: n, used: new Set(), nonlocal: new Set(), syms: new Map(), lambda: true })
      const ps = n.parameters.map(p => this.declare(p.name) + (p.questionToken ? '=None' : ''))
      const b = this.ex0(n.body); this.scopes.pop()
      return `(lambda${ps.length ? ' ' + ps.join(', ') : ''}: ${b})`
    }
    return this.def(n, `_f${++this.fnNo}`)
  }
  /** Emit a def into this.pre and return its name. */
  def(n, name) {
    const save = [this.out, this.ind, this.pre]; this.out = []; this.ind = 0; this.pre = []
    if (/^_[a-z]/.test(name) && !/^_f\d/.test(name)) name = `${name}_${++this.fnNo}`
    this.fnBody(n, name)
    const lines = this.out;[this.out, this.ind, this.pre] = save
    this.pre.push(...lines); return name
  }
  fnBody(n, name, isMethod) {
    this.scopes.push({ node: n, used: new Set(), nonlocal: new Set(), syms: new Map() })
    const ps = [], heads = []
    let opt = false
    for (const p of n.parameters) {
      if (p.dotDotDotToken) this.err(p, 'rest param')
      if (ts.isIdentifier(p.name)) {
        const nm = this.bindPat(p.name); if (p.questionToken || p.initializer) opt = true
        ps.push(`${nm}: Any${opt ? ' = None' : ''}`); if (p.initializer) heads.push([nm, p.initializer])
      } else { const t = `_p${ps.length}`; ps.push(`${t}: Any`); heads.push([t, p.name, true]) }
    }
    if (isMethod) ps.unshift('self')
    this.w(`def ${name}(${ps.join(', ')}) -> Any:`); this.ind++
    const mark = this.out.length
    for (const [nm, init, pat] of heads) {
      if (pat) this.destruct(init, nm)
      else { this.w(`if ${nm} is None:`); this.w(`    ${nm} = ${this.ex0(init)}`) }
    }
    if (ts.isBlock(n.body)) this.block(n.body); else { const e = this.ex0(n.body); this.flush(); this.w(`return ${e}`) }
    if (this.out.length === mark) this.w('pass')
    const nl = [...this.scope.nonlocal].map(s => '    '.repeat(this.ind) + s)
    this.out.splice(mark, 0, ...nl); this.ind--; this.scopes.pop()
  }
  flush() { const p = this.pre; this.pre = []; for (const l of p) this.w(l) }
  destruct(pat, src) {
    if (ts.isArrayBindingPattern(pat)) this.w(`${this.bindPat(pat)} = ${src}`)
    else for (const e of pat.elements) { if (e.dotDotDotToken) { const ks = pat.elements.filter(x => x !== e).map(x => pystr((x.propertyName || x.name).text)); this.w(`${this.bindPat(e.name)} = js.omit(${src}, ${ks.join(', ')})`); continue }
      const key = (e.propertyName || e.name).text; this.w(`${this.bindPat(e.name)} = ${src}.${attr(key)}`) }
  }
  // ---- calls
  args(n) { return n.arguments.map(a => ts.isSpreadElement(a) ? '*' + this.iter(a.expression) : this.ex0(a)) }
  call(n) {
    const c = unparen(n.expression)
    if (n.questionDotToken) this.err(n, 'optional call')
    if (ts.isIdentifier(c)) {
      const t = c.text, s = this.symOf(c), lib = s && s.declarations && prog.isSourceFileDefaultLibrary(s.declarations[0].getSourceFile())
      if (lib) {
        const a = this.args(n)
        if (t === 'String') return kind(n.arguments[0]) === 'string' ? this.str(n.arguments[0]) : `js.s(${a})`
        if (t === 'Number') return `js.number(${a})`
        if (t === 'Boolean') return `js.truthy(${a})`
        if (t === 'parseInt') return `js.parse_int(${a.join(', ')})`
        if (t === 'decodeURIComponent') return `js.decode_uri(${a})`
        if (t === 'parseFloat') return `js.parse_float(${a})`
        this.err(n, 'global call')
      }
      return `${this.ref(c)}(${this.args(n).join(', ')})`
    }
    if (!ts.isPropertyAccessExpression(c)) return `${this.ex(c)}(${this.args(n).join(', ')})`
    const o = c.expression, m = c.name.text, A = () => this.args(n), a0 = n.arguments[0]
    const ot = o.getText()
    if (ot === 'Object.prototype.hasOwnProperty' && m === 'call') return `js.has(${A().join(', ')})`
    if (ts.isIdentifier(o) && this.symOf(o) && this.symOf(o).declarations && prog.isSourceFileDefaultLibrary(this.symOf(o).declarations[0].getSourceFile())) {
      const a = A(); const F = { 'Math.min': 'min', 'Math.max': 'max', 'Math.abs': 'abs', 'Math.floor': 'js.floor', 'Math.round': 'js.round_', 'Math.pow': 'js.pow_', 'Math.ceil': 'js.ceil', 'Math.log10': 'js.log10', 'Math.trunc': 'js.trunc', 'Array.isArray': 'js.is_list', 'JSON.parse': 'js.json_parse', 'Object.keys': 'js.keys', 'Object.freeze': '', 'Number.isFinite': 'js.is_finite', 'Number.isSafeInteger': 'js.is_safe_int', 'Number.isInteger': 'js.is_int', 'String.fromCharCode': 'js.from_code', 'String.fromCodePoint': 'js.from_code' }[`${ot}.${m}`]
      if (ot === 'Object' && m === 'create') return 'js.Obj()'
      if (ot === 'Array' && m === 'from') { if (a0 && n.arguments.length === 1) return `list(${this.iter(a0)})`; return this.arrayFrom(n) }
      if (F === undefined) this.err(n, 'builtin')
      if (F === '') return a[0]
      if ((F === 'min' || F === 'max') && a.length === 1 && a[0][0] === '*') return `js.${F}_all(${a[0].slice(1)})`
      if ((F === 'min' || F === 'max') && a.some(x => x[0] === '*')) return `${F}(${a.join(', ')})`
      return `${F}(${a.join(', ')})`
    }
    let k = kind(o)
    if (/^union:/.test(k)) { const parts = k.slice(6).split('|'); if (parts.every(p => p === 'array' || p === 'match')) k = 'array' }
    if (c.questionDotToken) { const e = this.ex(o); const inner = this.method(n, k, e, m, o); return `(None if ${e} is None else ${inner})` }
    return this.method(n, k, null, m, o)
  }
  method(n, k, pre, m, o) {
    const e = pre || this.ex(o), A = () => this.args(n), a0 = n.arguments[0]
    const pe = ts.isStringLiteral(core(o)) ? e : e
    if (k === 'array' || k === 'match') {
      switch (m) {
        case 'push': { const a = A(); return a.length === 1 && a[0][0] !== '*' ? `${e}.append(${a[0]})` : `${e}.extend(${a.length === 1 ? a[0].slice(1) : '[' + a.join(', ') + ']'})` }
        case 'pop': return `js.pop(${e})`
        case 'shift': return `js.shift(${e})`
        case 'unshift': return `${e}.insert(0, ${A()})`
        case 'indexOf': return `js.index_of(${e}, ${A()})`
        case 'includes': return `(${this.ex(a0)} in ${e})`
        case 'join': { const el = ck.getIndexTypeOfType(ck.getNonNullableType(ck.getTypeAtLocation(o)), ts.IndexKind.Number); const sep = a0 ? this.ex(a0) : '","'; return el && kindT(el) === 'string' && ck.getNonNullableType(el) === el ? `${sep}.join(${this.strip(e)})` : `js.join(${e}, ${sep})` }
        case 'slice': { const a = A(); return `${e}[${a[0] || ''}:${a[1] || ''}]` }
        case 'concat': return `(${[e, ...A()].join(' + ')})`
        case 'fill': return `js.fill(${e}, ${A().join(', ')})`
        case 'splice': return `js.splice(${e}, ${A().join(', ')})`
        case 'reverse': return `js.reverse(${e})`
        case 'sort': return a0 ? `js.sort(${e}, ${this.ex0(a0)})` : `js.sort(${e})`
        case 'reduce': return `js.reduce(${e}, ${A().join(', ')})`
        case 'forEach': { const np = core(a0).parameters.length; return `js.for_each(${e}, ${this.ex0(a0)}, ${np})` }
        case 'filter': if (a0.getText() === 'Boolean') return `[_x for _x in ${e} if js.truthy(_x)]`; return this.comp(a0, e, (x, src, callx, tgt, f, fn) => callx ? `[${x} for ${tgt} in ${src} if ${callx}]` : ts.isIdentifier(fn.parameters[0].name) ? `[${x} for ${tgt} in ${src} if ${this.strip(this.cond(fn.body))}]` : `[_e for _e in ${src} if ${this.withPat(fn, '_e')}]`)
        case 'map': return a0.getText() === 'String' ? `[js.s(_x) for _x in ${e}]` : a0.getText() === 'Number' ? `[js.number(_x) for _x in ${e}]` : this.comp(a0, e, (x, src, callx, tgt, f, fn) => `[${callx || this.ex0(fn.body)} for ${tgt} in ${src}]`)
        case 'flatMap': return this.comp(a0, e, (x, src, callx, tgt, f, fn) => `[_y for ${tgt} in ${src} for _y in js.arr(${callx || this.ex0(fn.body)})]`)
        case 'some': return this.comp(a0, e, (x, src, callx, tgt, f, fn) => `any(${callx || this.cond(fn.body)} for ${tgt} in ${src})`)
        case 'every': return this.comp(a0, e, (x, src, callx, tgt, f, fn) => `all(${callx || this.cond(fn.body)} for ${tgt} in ${src})`)
        case 'find': return this.comp(a0, e, (x, src, callx, tgt, f, fn) => `next((${x === tgt ? x : x} for ${tgt} in ${src} if ${callx || this.strip(this.cond(fn.body))}), None)`)
        case 'findIndex': return this.comp(a0, e, (x, src, callx, tgt, f, fn) => `next((_i for _i, ${tgt} in enumerate(${src}) if ${callx || this.strip(this.cond(fn.body))}), -1)`)
      }
      this.err(n, 'array method ' + m)
    }
    if (k === 'string') {
      const a = A()
      switch (m) {
        case 'startsWith': return `${e}.startswith(${a.join(', ')})`
        case 'endsWith': return `${e}.endswith(${a})`
        case 'includes': return `(${this.ex(a0)} in ${e})`
        case 'indexOf': return a.length === 1 ? `${e}.find(${a[0]})` : `js.find(${e}, ${a.join(', ')})`
        case 'lastIndexOf': return a.length === 1 ? `${e}.rfind(${a[0]})` : `js.rfind(${e}, ${a.join(', ')})`
        case 'slice': return `${e}[${a[0] || ''}:${a[1] || ''}]`
        case 'toLowerCase': return `${e}.lower()`
        case 'toUpperCase': return `${e}.upper()`
        case 'trim': return `${e}.strip(js.WS)`
        case 'trimStart': return `${e}.lstrip(js.WS)`
        case 'trimEnd': return `${e}.rstrip(js.WS)`
        case 'charCodeAt': case 'codePointAt': return `js.${m === 'charCodeAt' ? 'cc' : 'cp'}(${this.strip(e)}, ${a})`
        case 'charAt': return `js.ch(${this.strip(e)}, ${a})`
        case 'split': return kind(a0) === 'regexp' ? `${a[0]}.split(${this.strip(e)})` : `js.split(${this.strip(e)}, ${a.join(', ')})`
        case 'normalize': return `js.normalize(${this.strip(e)}, ${a})`
        case 'padStart': return `js.pad_start(${this.strip(e)}, ${a.join(', ')})`
        case 'repeat': return `(${e} * ${this.ex(a0)})`
        case 'match': return `${a[0]}.match(${this.strip(e)})`
        case 'matchAll': return `${a[0]}.match_all(${this.strip(e)})`
        case 'search': return `${a[0]}.search(${this.strip(e)})`
        case 'replace': {
          const r = core(n.arguments[1])
          if (kind(a0) !== 'regexp') return `${e}.replace(${a[0]}, ${a[1]}, 1)`
          if (ts.isStringLiteral(r) || kind(r) === 'string') return `${a[0]}.replace(${this.strip(e)}, ${a[1]})`
          const np = ts.isArrowFunction(r) ? r.parameters.length : r.getText() === 'String' ? 1 : ck.getTypeAtLocation(r).getCallSignatures()[0].parameters.length
          return `${a[0]}.replace_fn(${this.strip(e)}, ${a[1]}, ${np})`
        }
      }
      this.err(n, 'string method ' + m)
    }
    if (k === 'set') { if (m === 'has') return `(${this.ex(a0)} in ${e})`; if (m === 'add') return `${e}.add(${A()})`; if (m === 'delete') return `${e}.delete(${A()})` }
    if (k === 'map' || k === 'weakmap') switch (m) {
      case 'get': return `${e}.get(${A()})`
      case 'has': return `(${this.ex(a0)} in ${e})`
      case 'set': return `${e}.__setitem__(${A().join(', ')})`
      case 'clear': return `${e}.clear()`
      case 'delete': return `${e}.pop(${A()}, None)`
      case 'keys': case 'values': return `list(${e}.${m}())`
      case 'entries': return `list(${e}.items())`
    }
    if (k === 'regexp') { if (m === 'test' || m === 'exec') return `${e}.${m}(${A()})` }
    if (k === 'number') { if (m === 'toString') return `js.to_base(${e}, ${A()})`; if (m === 'toPrecision') return `js.to_precision(${e}, ${A()})`; if (m === 'toFixed') return `js.to_fixed(${e}, ${A()})` }
    if (k === 'obj') return `${e}.${attr(m)}(${A().join(', ')})`
    this.err(n, `method ${m} on ${k}`)
  }
  withPat(fn, v) { // destructured param in filter
    const names = fn.parameters[0].name.elements.map(e => ts.isOmittedExpression(e) ? '_' : this.names.get(this.symOf(e.name)))
    return `(lambda ${names.map((x, i) => x === '_' ? `_u${i}` : x).join(', ')}, *_r: ${this.strip(this.cond(fn.body))})(*${v})`
  }
  arrayFrom(n) { const o = n.arguments[0], f = core(n.arguments[1]); if (ts.isObjectLiteralExpression(o)) { const len = this.ex0(o.properties[0].initializer); return `[${this.ex(f)}(None, _i) for _i in range(${len})]` } return this.comp(f, this.iter(o), (x, src, callx, tgt, ff, fn) => `[${callx || this.ex0(fn.body)} for ${tgt} in ${src}]`) }
  newx(n) {
    const c = n.expression.getText(), a = n.arguments ? this.args(n) : []
    if (c === 'Set') { const x = n.arguments && n.arguments[0]; return x ? `js.JSSet(${this.strip(this.iter(x))})` : 'js.JSSet()' }
    if (c === 'Map') return a.length ? `js.new_map(${a[0]})` : '{}'
    if (c === 'WeakMap') return 'js.WeakMap()'
    if (c === 'RegExp') return `js.re(${a.join(', ')})`
    if (c === 'Uint8Array') return `[0] * (${a[0]})`
    if (c === 'Array') return `[None] * (${a[0]})`
    return `${this.ref(n.expression)}(${a.join(', ')})`
  }
  // ---- statements
  comments(n) {
    const r = ts.getLeadingCommentRanges(this.sf.text, n.getFullStart()) || []
    for (const c of r) {
      let t = this.sf.text.slice(c.pos, c.end)
      const ls = t.startsWith('//') ? [t.slice(2)] : t.replace(/^\/\*\*?/, '').replace(/\*\/$/, '').split('\n').map(l => l.replace(/^\s*\*( |$)/, ' ').replace(/^\s+/, ' '))
      for (let l of ls) { l = l.trimEnd(); if (l.trim() || ls.length === 1) this.w('#' + (l.startsWith(' ') ? l : l ? ' ' + l : '')) }
    }
  }
  block(b) { const n0 = this.out.length; const st = ts.isBlock(b) ? b.statements : [b]; for (const s of st) this.stmt(s); if (!this.out.slice(n0).some(l => !/^\s*#/.test(l))) this.w('pass') }
  body(b) { this.ind++; this.block(b); this.ind-- }
  line(s) { this.flush(); this.w(s) }
  stmt(n) {
    if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return
    this.comments(n)
    switch (n.kind) {
      case K.VariableStatement: for (const d of n.declarationList.declarations) this.vdecl(d); return
      case K.FunctionDeclaration: { const nm = this.scopes.length === 1 ? modName(n.name.text) : this.declare(n.name); if (cfg.overrides && cfg.overrides[`${this.m.ts}.${n.name.text}`]) { for (const l of cfg.overrides[`${this.m.ts}.${n.name.text}`]) this.w(l); return } this.fnBody(n, nm); return }
      case K.ClassDeclaration: return this.klass(n)
      case K.ExpressionStatement: return this.estmt(n.expression)
      case K.ReturnStatement: { const e = n.expression ? ' ' + this.ex0(n.expression) : ''; return this.line('return' + e) }
      case K.IfStatement: return this.ifs(n, 'if')
      case K.Block: for (const s of n.statements) this.stmt(s); return
      case K.ForOfStatement: return this.forOf(n)
      case K.ForStatement: return this.forS(n)
      case K.WhileStatement: { const c = this.strip(this.cond(n.expression)); this.line(`while ${c}:`); this.loops().push(null); this.body(n.statement); this.loops().pop(); return }
      case K.BreakStatement: if (n.label) this.err(n, 'label'); return this.w('break')
      case K.ContinueStatement: { if (n.label) this.err(n, 'label'); const l = this.loops(); const inc = l[l.length - 1]; if (inc) for (const i of inc) this.estmt(i); return this.w('continue') }
      case K.ThrowStatement: return this.line(`raise ${this.ex0(n.expression)}`)
      case K.TryStatement: {
        this.w('try:'); this.body(n.tryBlock); const v = n.catchClause.variableDeclaration
        this.w(`except Exception${v ? ' as ' + this.declare(v.name) : ''}:`); this.body(n.catchClause.block); if (n.finallyBlock) this.err(n, 'finally'); return
      }
      case K.SwitchStatement: return this.sw(n)
      case K.EmptyStatement: return
    }
    this.err(n, 'statement ' + K[n.kind])
  }
  loops() { return this.scope.loops || (this.scope.loops = []) }
  vdecl(d) {
    if (!ts.isIdentifier(d.name)) { const e = this.ex0(d.initializer); this.flush(); if (ts.isObjectBindingPattern(d.name)) { const t = `_t${++this.fnNo}`; this.w(`${t} = ${e}`); this.destruct(d.name, t) } else this.destruct(d.name, e); return }
    const top = this.scopes.length === 1
    const nm = top ? modName(d.name.text) : this.declare(d.name)
    const init = d.initializer && core(d.initializer)
    if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) { this.fnBody(init, nm); return }
    const ov = cfg.overrides && cfg.overrides[`${this.m.ts}.${d.name.text}`]
    if (ov) { for (const l of ov) this.w(l); return }
    const e = d.initializer ? this.ex0(d.initializer) : 'None'
    this.flush()
    if (top) this.w(`${nm}: Any = ${e}`)
    else { const an = this.scope.annot || (this.scope.annot = new Set()); const known = an.has(nm) || (this.scope.bound && this.scope.bound.has(nm)); an.add(nm); this.w(`${nm}${known ? '' : ': Any'} = ${e}`) }
  }
  klass(n) {
    const nm = this.scopes.length === 1 ? modName(n.name.text) : this.declare(n.name)
    const ext = n.heritageClauses && n.heritageClauses.length ? 'Exception' : null
    this.w(`class ${nm}${ext ? `(${ext})` : ''}:`); this.ind++
    if (ext) { this.w('pass'); this.ind--; return }
    const props = n.members.filter(ts.isPropertyDeclaration), ctor = n.members.find(ts.isConstructorDeclaration)
    const ps = ctor ? ctor.parameters.map(p => p.name.text) : []
    this.w(`def __init__(self${ps.map(p => `, ${p}: Any`).join('')}) -> None:`)
    for (const p of ps) this.w(`    self.${p} = ${p}`)
    for (const p of props) this.w(`    self.${p.name.text}: Any = ${this.ex0(p.initializer)}`)
    for (const m of n.members.filter(ts.isMethodDeclaration)) { this.fnBody(m, m.name.text, true) }
    this.ind--
  }
  ifs(n, kw) {
    const c = this.strip(this.cond(n.expression))
    if (kw === 'elif' && this.pre.length) { this.w('else:'); this.ind++; this.flush(); this.w(`if ${c}:`); this.body(n.thenStatement); if (n.elseStatement) this.els(n.elseStatement); this.ind--; return }
    this.flush(); this.w(`${kw} ${c}:`); this.body(n.thenStatement); if (n.elseStatement) this.els(n.elseStatement)
  }
  els(e) { if (ts.isIfStatement(e)) { this.ifs(e, 'elif') } else { this.w('else:'); this.body(e) } }
  estmt(e) {
    e = unparen(e)
    if (ts.isPostfixUnaryExpression(e) || (ts.isPrefixUnaryExpression(e) && (e.operator === K.PlusPlusToken || e.operator === K.MinusMinusToken))) { return this.line(`${this.target(e.operand)} ${e.operator === K.PlusPlusToken ? '+=' : '-='} 1`) }
    if (ts.isVoidExpression(e)) return
    if (ts.isDeleteExpression(e)) { const p = e.expression; return this.line(`js.delete(${this.ex(p.expression)}, ${pystr(p.name.text)})`) }
    if (ts.isBinaryExpression(e)) {
      const o = e.operatorToken.kind
      if (o === K.CommaToken) { this.estmt(e.left); this.estmt(e.right); return }
      if (o === K.EqualsToken) {
        const l = core(e.left)
        if (ts.isPropertyAccessExpression(l) && l.name.text === 'length' && kind(l.expression) === 'array') return this.line(`del ${this.ex(l.expression)}[${this.ex0(e.right)}:]`)
        if (ts.isElementAccessExpression(l)) { const k = kind(l.expression); if (k === 'array') { const r = this.ex0(e.right); return this.line(`js.setidx(${this.ex(l.expression)}, ${this.ex0(l.argumentExpression)}, ${r})`) } return this.line(`js.setkey(${this.ex(l.expression)}, ${this.ex0(l.argumentExpression)}, ${this.ex0(e.right)})`) }
        if (ts.isPropertyAccessExpression(l) && kind(l.expression) === 'dict') return this.line(`js.setkey(${this.ex(l.expression)}, ${pystr(l.name.text)}, ${this.ex0(e.right)})`)
        // chained a = b = c
        const rr = unparen(e.right)
        if (ts.isBinaryExpression(rr) && rr.operatorToken.kind === K.EqualsToken) { this.estmt(rr); return this.line(`${this.target(l)} = ${this.target(core(rr.left))}`) }
        const r = this.ex0(e.right); return this.line(`${this.target(l)} = ${r}`)
      }
      if (o === K.PlusEqualsToken) { const r = kind(e.left) === 'string' ? this.str(e.right) : this.ex0(e.right); return this.line(`${this.target(e.left)} += ${r}`) }
      const T = { [K.MinusEqualsToken]: '-=', [K.AsteriskEqualsToken]: '*=', [K.BarEqualsToken]: '|=' }
      if (T[o]) return this.line(`${this.target(e.left)} ${T[o]} ${this.ex0(e.right)}`)
      if (o === K.QuestionQuestionEqualsToken) { const t = this.target(core(e.left)); const r = this.ex0(e.right); this.flush(); this.w(`if ${t} is None:`); this.w(`    ${t} = ${r}`); return }
      if (o === K.AmpersandAmpersandToken) { const c = this.strip(this.cond(e.left)); this.line(`if ${c}:`); this.ind++; this.estmt(e.right); this.ind--; return }
    }
    const x = this.ex0(e)
    const m = /^(.+)\.__setitem__\(/.exec(x)
    if (m && ts.isCallExpression(e) && e.arguments.length === 2 && ts.isPropertyAccessExpression(e.expression)) { const [a, b] = this.args(e); return this.line(`${this.ex(e.expression.expression)}[${a}] = ${b}`) }
    this.line(x)
  }
  target(n) {
    n = core(n)
    if (ts.isIdentifier(n)) return this.assignTarget(n)
    if (ts.isPropertyAccessExpression(n)) return `${this.ex(n.expression)}.${attr(n.name.text)}`
    if (ts.isElementAccessExpression(n)) return `${this.ex(n.expression)}[${this.ex0(n.argumentExpression)}]`
    this.err(n, 'target')
  }
  forOf(n) {
    let src = this.strip(this.iter(n.expression)); if (ts.isArrayLiteralExpression(core(n.expression)) && core(n.expression).elements.some(ts.isArrayLiteralExpression)) src = `js.arr(${src})`; const d = n.initializer.declarations[0]
    const mut = mutated(n.expression, n.statement, this)
    this.flush()
    if (ts.isObjectBindingPattern(d.name)) { const t = `_t${++this.fnNo}`; this.w(`for ${t} in ${src}:`); this.ind++; this.destruct(d.name, t); this.ind-- }
    else { let t = this.bindPat(d.name); if (t[0] === '(') t = t.slice(1, -1); this.w(`for ${t} in ${mut === 'copy' ? `list(${src})` : src}:`) }
    this.loops().push(null); this.body(n.statement); this.loops().pop()
  }
  forS(n) {
    // for (let i = a; i < b; i++) with i untouched and a stable bound → range
    const ds = n.initializer && ts.isVariableDeclarationList(n.initializer) ? n.initializer.declarations : null
    if (ds && ds.length === 1 && n.condition && n.incrementor && ts.isBinaryExpression(n.condition)) {
      const c = n.condition, id = ds[0].name, op = c.operatorToken.kind
      const inc = n.incrementor, plus = ts.isPostfixUnaryExpression(inc) && inc.operator === K.PlusPlusToken && inc.operand.getText() === id.text
      if (plus && c.left.getText() === id.text && (op === K.LessThanToken || op === K.LessThanEqualsToken) && !assigns(id.text, n.statement) && stable(c.right, n.statement)) {
        const a = this.ex0(ds[0].initializer), nm = this.bindPat(id); let b = this.ex0(c.right); if (op === K.LessThanEqualsToken) b += ' + 1'
        this.flush(); this.w(`for ${nm} in range(${a === '0' ? '' : a + ', '}${b}):`); this.loops().push(null); this.body(n.statement); this.loops().pop(); return
      }
    }
    if (ds) for (const d of ds) this.vdecl(d); else if (n.initializer) this.estmt(n.initializer)
    const c = n.condition ? this.strip(this.cond(n.condition)) : 'True'
    this.line(`while ${c}:`)
    this.loops().push(n.incrementor ? [n.incrementor] : null); this.body(n.statement); this.loops().pop()
    if (n.incrementor) { this.ind++; this.estmt(n.incrementor); this.ind-- }
  }
  sw(n) {
    const v = `_s${++this.fnNo}`; const e = this.ex0(n.expression); this.line(`${v} = ${e}`)
    let labels = [], kw = 'if', def = null
    const cl = n.caseBlock.clauses
    for (const c of cl) {
      if (ts.isDefaultClause(c)) { def = c; if (c !== cl[cl.length - 1]) this.err(n, 'default not last'); continue }
      labels.push(this.ex0(c.expression)); if (!c.statements.length) continue
      this.w(`${kw} ${labels.map(l => `${v} == ${l}`).join(' or ')}:`); kw = 'elif'; labels = []
      this.ind++; let st = c.statements.length === 1 && ts.isBlock(c.statements[0]) ? c.statements[0].statements : c.statements
      const last = st[st.length - 1]; if (!(ts.isBreakStatement(last) || ts.isReturnStatement(last) || ts.isContinueStatement(last)) && c !== cl[cl.length - 1]) this.err(c, 'fallthrough')
      const k0 = this.out.length; for (const s of st) if (s !== last || !ts.isBreakStatement(s)) this.stmt(s); if (this.out.length === k0) this.w('pass'); this.ind--
    }
    if (def) { this.w('else:'); this.ind++; for (const s of def.statements) this.stmt(s); this.ind-- }
  }
  run() {
    const st = this.sf.statements
    for (const s of st) { if (s.name && (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s))) this.modNames.add(modName(s.name.text)); if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) this.modNames.add(modName(d.name.text)); if (ts.isImportDeclaration(s) && s.importClause && !s.importClause.isTypeOnly) for (const e of s.importClause.namedBindings.elements) this.modNames.add(modName(e.name.text)) }
    const hoist = s => ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)
    const head = []; for (const c of ts.getLeadingCommentRanges(this.sf.text, 0) || []) head.push(this.sf.text.slice(c.pos, c.end))
    for (const s of st.filter(hoist)) { this.out.push('', ''); this.stmt(s) }
    this.out.push('', '')
    for (const s of st.filter(s => !hoist(s))) this.stmt(s)
    const L = [`# Generated from src/${this.m.ts}.ts by scripts/python-port/ts2py.cjs. Do not edit: change the`, '# TypeScript source and run the generator again.', 'from __future__ import annotations', '', 'from typing import Any', '', 'from . import _js as js']
    for (const [mod, names] of Object.entries(this.imports || {})) L.push(`from .${PYMOD[mod]} import ${[...names].sort().join(', ')}`)
    L.push('')
    for (const r of this.res) L.push(`${r.nm} = ${r.lit}`)
    return [...L, ...this.out].join('\n').replace(/\n{4,}/g, '\n\n\n') + '\n'
  }
}
const modName = n => RESERVED.has(n) ? n + '_' : n
const isLogical = n => ts.isBinaryExpression(n) && [K.AmpersandAmpersandToken, K.BarBarToken].includes(n.operatorToken.kind)
function topComma(s) { let d = 0, q = false; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '\\') i++; else if (c === '"') q = false; continue } if (c === '"') q = true; else if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === ',' && d === 0) return true } return false }
function blockOf(id) { let n = id.parent; while (n && !(ts.isBlock(n) || ts.isSourceFile(n) || ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isFunctionLike(n) || ts.isCaseClause(n) || ts.isCatchClause(n))) n = n.parent; return n && ts.isBlock(n) && n.parent && ts.isFunctionLike(n.parent) ? n.parent : n }
function isAnc(a, b) { while (b) { if (a === b) return true; b = b.parent } return false }
function hasBlockFn(n) { let r = false; const v = x => { if (r) return; if (ts.isArrowFunction(x) && ts.isBlock(x.body)) { r = true; return } ts.forEachChild(x, v) }; v(n); return r }
function assigns(name, n) { let r = false; const v = x => { if (r) return; if ((ts.isBinaryExpression(x) && x.operatorToken.kind >= K.FirstAssignment && x.operatorToken.kind <= K.LastAssignment && core(x.left).getText() === name) || ((ts.isPostfixUnaryExpression(x) || ts.isPrefixUnaryExpression(x)) && [K.PlusPlusToken, K.MinusMinusToken].includes(x.operator) && core(x.operand).getText() === name)) { r = true; return } ts.forEachChild(x, v) }; v(n); return r }
function stable(b, body) {
  b = core(b)
  if (ts.isNumericLiteral(b)) return true
  if (ts.isIdentifier(b)) return !assigns(b.text, body)
  if (ts.isPropertyAccessExpression(b) && b.name.text === 'length' && kind(b.expression) === 'string') { const e = core(b.expression); return (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e)) && !assigns(e.getText(), body) }
  if (ts.isPropertyAccessExpression(b) && b.name.text === 'length' && kind(b.expression) === 'array') { const t = core(b.expression).getText(); return !assigns(t, body) && !new RegExp(`${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.(push|pop|shift|unshift|splice|length =)`).test(body.getText()) }
  if (ts.isBinaryExpression(b)) return stable(b.left, body) && stable(b.right, body)
  return false
}
function mutated(e, body) { const t = core(e).getText(); return /^\w+$/.test(t) && (kind(e) === 'set' || kind(e) === 'map') && new RegExp(`\\b${t}\\.(add|set|delete)\\(`).test(body.getText()) ? 'copy' : null }

const allNames = {}
for (const m of cfg.modules) {
  const sf = prog.getSourceFile(path.resolve(repo, 'src', m.ts + '.ts'))
  const code = new Mod(sf, m).run()
  fs.writeFileSync(path.join(outDir, m.py + '.py'), code)
  console.log(m.ts, code.split('\n').length, 'lines')
}

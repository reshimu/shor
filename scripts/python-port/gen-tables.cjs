// Writes _unicode.py: the Unicode property tables the package's patterns use.
// Usage: node gen-tables.cjs <repo> > _unicode.py
const fs = require('fs'), path = require('path')
const dir = path.join(process.argv[2], 'src'), names = new Set()
for (const f of fs.readdirSync(dir)) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\\[pP]\{([A-Za-z_=]+)\}/g)) names.add(m[1])
console.log(`# Generated from Unicode ${process.versions.unicode} by scripts/python-port/gen-tables.cjs. Do not edit.`)
console.log('# Each entry: gap from the previous range, then "." and range length - 1, base 36.')
console.log('TABLES: dict[str, str] = {')
for (const k of [...names].sort()) {
  const re = new RegExp(`^\\p{${k}}$`, 'u'); let prev = 0, s = -1; const parts = []
  for (let c = 0; c <= 0x110000; c++) {
    const hit = c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) && re.test(String.fromCodePoint(c))
    if (hit && s < 0) s = c
    if (!hit && s >= 0) { parts.push((s - prev).toString(36) + (c - 1 > s ? '.' + (c - 1 - s).toString(36) : '')); prev = c - 1; s = -1 }
  }
  const v = parts.join(' ')
  console.log(`    "${k}": (`); for (let i = 0; i < v.length; i += 100) console.log(`        "${v.slice(i, i + 100)}"`); console.log('    ),')
}
console.log('}')

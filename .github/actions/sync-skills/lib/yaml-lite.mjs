// Minimal YAML subset parser for mirror.yml and .github/skills.yml.
// Supports: comments, nested maps, block lists (of scalars or maps),
// flow lists ([a, b]), and plain/quoted scalars. Nothing else.
const scalar = (raw) => {
  const s = raw.trim()
  if (s === '' || s === '~' || s === 'null') return null
  if (s === 'true') return true
  if (s === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1)
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim()
    return inner ? inner.split(',').map((x) => scalar(x)) : []
  }
  return s
}

const stripComment = (line) => {
  let q = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) { if (c === q) q = null; continue }
    if (c === '"' || c === "'") q = c
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i)
  }
  return line
}

export function parseYaml(text) {
  const lines = text.split(/\r?\n/)
    .map((l) => stripComment(l).replace(/\s+$/, ''))
    .filter((l) => l.trim() !== '' && l.trim() !== '---')
    .map((l) => ({ indent: l.length - l.trimStart().length, text: l.trim() }))
  let i = 0
  const parseBlock = (indent) => {
    if (i >= lines.length) return null
    if (lines[i].text.startsWith('- ') || lines[i].text === '-') return parseList(lines[i].indent)
    return parseMap(indent)
  }
  const parseMap = (indent, into = {}) => {
    while (i < lines.length && lines[i].indent === indent && !lines[i].text.startsWith('-')) {
      const m = lines[i].text.match(/^([^:]+):(?:\s+(.*))?$/)
      if (!m) throw new Error(`yaml-lite: cannot parse line: ${lines[i].text}`)
      const key = m[1].trim().replace(/^["']|["']$/g, '')
      i++
      if (m[2] !== undefined && m[2] !== '') into[key] = scalar(m[2])
      else if (i < lines.length && (lines[i].indent > indent || (lines[i].indent === indent && lines[i].text.startsWith('-')))) into[key] = parseBlock(lines[i].indent)
      else into[key] = null
    }
    return into
  }
  const parseList = (indent) => {
    const out = []
    while (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith('- ') || lines[i].text === '-')) {
      const rest = lines[i].text.slice(1).trim()
      if (rest === '') { i++; out.push(parseBlock(lines[i].indent)); continue }
      const m = rest.match(/^([^:\s][^:]*):(?:\s+(.*))?$/)
      if (m && !rest.startsWith('"') && !rest.startsWith("'")) {
        // map item: treat "- key: v" as first line of a map at indent+2
        const itemIndent = indent + 2
        lines[i] = { indent: itemIndent, text: rest }
        out.push(parseMap(itemIndent))
      } else {
        out.push(scalar(rest))
        i++
      }
    }
    return out
  }
  const result = parseBlock(lines.length ? lines[0].indent : 0)
  if (i < lines.length) throw new Error(`yaml-lite: unexpected indentation at: ${lines[i].text}`)
  return result ?? {}
}

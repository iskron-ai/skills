// Reads the engine's .d.mts declarations and checks JSON values against the
// subset of TypeScript type syntax that surface uses: string literals,
// primitives, named aliases and interfaces, unions, arrays, inline objects.
// Anything else is reported, not guessed.

function closing(src, open) {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

function splitTop(text, sep) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ('{([<'.includes(c)) depth++;
    else if ('})]>'.includes(c) && text[i - 1] !== '=') depth--;
    else if (c === sep && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

function members(body) {
  const out = new Map();
  for (const part of splitTop(body, ';')) {
    const m = part.match(/^(?:readonly\s+)?(\w+|'[^']+')(\?)?\s*:\s*([\s\S]+)$/);
    if (m) out.set(m[1].replace(/^'|'$/g, ''), { optional: Boolean(m[2]), type: m[3].trim() });
  }
  return out;
}

export function parseSurface(src) {
  const interfaces = new Map();
  const aliases = new Map();
  for (const m of src.matchAll(/(?:export\s+)?interface\s+(\w+)(?:<[^>]*>)?(?:\s+extends\s+[^{]+)?\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    interfaces.set(m[1], members(src.slice(open + 1, closing(src, open))));
  }
  for (const m of src.matchAll(/(?:export\s+)?type\s+(\w+)(?:<[^>]*>)?\s*=\s*/g)) {
    const start = m.index + m[0].length;
    const rest = src.slice(start);
    const end = splitTop(rest, ';')[0];
    aliases.set(m[1], end);
  }
  return { interfaces, aliases };
}

export function createChecker(surface) {
  const { interfaces, aliases } = surface;

  function member(owner, name) {
    const found = interfaces.get(owner)?.get(name);
    if (!found) throw new Error(`type surface lacks ${owner}.${name}`);
    return found.type;
  }

  function literals(type) {
    const out = [];
    for (const alt of splitTop(type, '|')) {
      const lit = alt.match(/^'([^']*)'$/);
      if (lit) out.push(lit[1]);
      else if (aliases.has(alt)) out.push(...literals(aliases.get(alt)));
      else throw new Error(`${alt} is not a string-literal union`);
    }
    return out;
  }

  function objectCheck(value, fields, path, partial, issues) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return issues.push(`${path}: expected object`);
    for (const [name, field] of fields) if (!partial && !field.optional && !(name in value)) issues.push(`${path}: missing ${name}`);
    for (const [key, item] of Object.entries(value)) {
      const field = fields.get(key);
      if (!field) issues.push(`${path}: ${key} is not a field of the surface type`);
      else check(item, field.type, `${path}.${key}`, partial, issues);
    }
  }

  function check(value, type, path, partial, issues) {
    type = type.trim();
    const alts = splitTop(type, '|');
    if (alts.length > 1) {
      for (const alt of alts) {
        const trial = [];
        check(value, alt, path, partial, trial);
        if (!trial.length) return;
      }
      return issues.push(`${path}: ${JSON.stringify(value)} is not ${type.replace(/\s+/g, ' ')}`);
    }
    if (type.startsWith('(') && type.endsWith(')')) return check(value, type.slice(1, -1), path, partial, issues);
    const bare = type.replace(/^readonly\s+/, '');
    if (bare.endsWith('[]')) {
      if (!Array.isArray(value)) return issues.push(`${path}: expected array`);
      return value.forEach((item, i) => check(item, bare.slice(0, -2), `${path}[${i}]`, partial, issues));
    }
    const nonEmpty = bare.match(/^NonEmpty<(.+)>$/);
    if (nonEmpty) {
      if (!Array.isArray(value) || !value.length) return issues.push(`${path}: expected non-empty array`);
      return value.forEach((item, i) => check(item, nonEmpty[1], `${path}[${i}]`, partial, issues));
    }
    const lit = bare.match(/^'([^']*)'$/);
    if (lit) return value === lit[1] ? undefined : issues.push(`${path}: expected '${lit[1]}'`);
    if (['string', 'number', 'boolean'].includes(bare)) return typeof value === bare ? undefined : issues.push(`${path}: expected ${bare}`);
    if (bare === 'null') return value === null ? undefined : issues.push(`${path}: expected null`);
    if (bare === 'true' || bare === 'false') return value === (bare === 'true') ? undefined : issues.push(`${path}: expected ${bare}`);
    if (bare === 'Json') return;
    if (bare === 'JsonObject') return value && typeof value === 'object' && !Array.isArray(value) ? undefined : issues.push(`${path}: expected object`);
    if (bare.startsWith('{') && bare.endsWith('}')) return objectCheck(value, members(bare.slice(1, -1)), path, partial, issues);
    if (interfaces.has(bare)) return objectCheck(value, interfaces.get(bare), path, partial, issues);
    if (aliases.has(bare)) return check(value, aliases.get(bare), path, partial, issues);
    issues.push(`${path}: unsupported surface type ${bare}`);
  }

  return {
    member,
    literals,
    keys: (type) => [...members(type.trim().replace(/^\{|\}$/g, '')).keys()],
    has: (name) => interfaces.has(name) || aliases.has(name),
    alias: (name) => aliases.get(name),
    check: (value, type, path, issues, partial = false) => check(value, type, path, partial, issues),
  };
}

import { readFileSync } from 'node:fs';

const root = new URL('../fixtures/oracle-golden/', import.meta.url);
const errors = [];
let schema;
let corpus;
let api;
try {
  schema = JSON.parse(readFileSync(new URL('v1.schema.json', root), 'utf8'));
  corpus = JSON.parse(readFileSync(new URL('v1.json', root), 'utf8'));
  api = readFileSync(new URL('../js/bridge/oracle-engine-api.d.mts', import.meta.url), 'utf8');
} catch (error) {
  console.error(`Cannot read JSON: ${error.message}`);
  process.exit(1);
}

// Implements the schema keywords used by v1, not a general JSON Schema validator.
function check(value, rule, path, issues) {
  const fail = (message) => issues.push(`${path}: ${message}`);
  if (rule.$ref) {
    const ref = rule.$ref.split('/').slice(1).reduce((part, key) => part?.[key], schema);
    if (!ref) return fail(`unresolved reference ${rule.$ref}`);
    return check(value, ref, path, issues);
  }
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'number' && Number.isInteger(value) ? 'integer' : typeof value;
  const types = rule.type === undefined ? [] : Array.isArray(rule.type) ? rule.type : [rule.type];
  if (types.length && !types.includes(type) && !(type === 'integer' && types.includes('number'))) {
    return fail(`expected ${types.join(' or ')}, got ${type}`);
  }
  if ('const' in rule && JSON.stringify(value) !== JSON.stringify(rule.const)) fail(`expected ${JSON.stringify(rule.const)}`);
  if (rule.enum && !rule.enum.includes(value)) fail('not an allowed value');
  if (typeof value === 'string') {
    if (rule.minLength !== undefined && value.length < rule.minLength) fail('string too short');
    if (rule.pattern && !new RegExp(rule.pattern).test(value)) fail('pattern mismatch');
  }
  if (typeof value === 'number') {
    if (rule.minimum !== undefined && value < rule.minimum) fail('below minimum');
    if (rule.maximum !== undefined && value > rule.maximum) fail('above maximum');
  }
  if (Array.isArray(value)) {
    if (rule.minItems !== undefined && value.length < rule.minItems) fail('too few items');
    if (rule.maxItems !== undefined && value.length > rule.maxItems) fail('too many items');
    if (rule.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) fail('duplicate items');
    if (rule.items) value.forEach((item, index) => check(item, rule.items, `${path}[${index}]`, issues));
  } else if (value !== null && typeof value === 'object') {
    for (const key of rule.required ?? []) if (!(key in value)) fail(`missing ${key}`);
    for (const [key, item] of Object.entries(value)) {
      if (rule.properties?.[key]) check(item, rule.properties[key], `${path}.${key}`, issues);
      else if (rule.additionalProperties === false) fail(`unexpected ${key}`);
    }
  }
  for (const sub of rule.allOf ?? []) check(value, sub, path, issues);
  if (rule.oneOf) {
    const matches = rule.oneOf.filter((sub) => {
      const trial = [];
      check(value, sub, path, trial);
      return trial.length === 0;
    }).length;
    if (matches !== 1) fail(`oneOf matched ${matches} alternatives`);
  }
  if (rule.if) {
    const trial = [];
    check(value, rule.if, path, trial);
    if (trial.length === 0 && rule.then) check(value, rule.then, path, issues);
  }
}

check(corpus, schema, '$', errors);
// PhenomenonRef.kind names are the structured consumed/produced trace kinds.
const kindDeclaration = api.match(/export interface PhenomenonRef\s*\{[\s\S]*?readonly kind:\s*([^;]+);/);
const traceKinds = new Set([...((kindDeclaration?.[1] ?? '').matchAll(/'([^']+)'/g))].map((match) => match[1]));
if (!traceKinds.size) errors.push('Could not parse PhenomenonRef trace kinds from oracle-engine-api.d.mts');

function normalizedInput(input, factor) {
  const copy = structuredClone(input);
  if (factor === 'call.arguments spoofed envelope fields') {
    copy.call.arguments = { what: copy.call.arguments.what };
  } else if (factor === 'word source (document versus stamped human message)') {
    delete copy.document;
    delete copy.human_message;
  } else if (factor === 'upstream materialization result') {
    delete copy.upstream;
  } else {
    const parts = factor.split('.');
    let parent = copy;
    for (const part of parts.slice(0, -1)) parent = parent?.[part];
    if (parent && typeof parent === 'object') delete parent[parts.at(-1)];
  }
  return copy;
}

if (Array.isArray(corpus.fixtures)) {
  const byId = new Map();
  for (const fixture of corpus.fixtures) {
    if (!fixture || typeof fixture !== 'object') continue;
    if (byId.has(fixture.id)) errors.push(`Duplicate id: ${fixture.id}`);
    byId.set(fixture.id, fixture);
    if (!fixture.input?.envelope || typeof fixture.input.envelope !== 'object' || Array.isArray(fixture.input.envelope)) errors.push(`${fixture.id}: missing envelope`);
    if (!Array.isArray(fixture.layer) || !fixture.layer.length || fixture.layer.some((layer) => !['gateway', 'api', 'engine', 'bridge'].includes(layer))) errors.push(`${fixture.id}: invalid layer array`);
    const kinds = fixture.expect?.trace_must?.kinds;
    if (Array.isArray(kinds)) for (const kind of kinds) if (!traceKinds.has(kind)) errors.push(`${fixture.id}: unknown trace kind ${kind}`);
    const stubs = fixture.input?.model_stub;
    if (Array.isArray(stubs)) for (const stub of stubs) if (!traceKinds.has(stub?.trace_kind)) errors.push(`${fixture.id}: unknown model stub trace kind ${stub?.trace_kind}`);
    const expectedPrefix = `${fixture.frontier}-${fixture.polarity === 'negative' ? 'neg' : 'twin'}-`;
    if (typeof fixture.id === 'string' && !fixture.id.startsWith(expectedPrefix)) errors.push(`${fixture.id}: id does not match frontier and polarity`);
  }
  for (const fixture of corpus.fixtures) {
    if (!fixture || !Array.isArray(fixture.pair)) continue;
    for (const id of fixture.pair) {
      const other = byId.get(id);
      if (!other) errors.push(`${fixture.id}: unknown pair ${id}`);
      else {
        if (other.frontier !== fixture.frontier || other.polarity === fixture.polarity) errors.push(`${fixture.id}: invalid opposite pair ${id}`);
        if (!Array.isArray(other.pair) || !other.pair.includes(fixture.id)) errors.push(`${fixture.id}: pair ${id} is not reciprocal`);
        if (fixture.differs_by !== other.differs_by || typeof fixture.differs_by !== 'string' || !fixture.differs_by.trim()) errors.push(`${fixture.id}: pair must name the same single factor`);
        if (fixture.polarity === 'negative' && fixture.input && other.input && fixture.differs_by === other.differs_by) {
          if (JSON.stringify(fixture.input) === JSON.stringify(other.input)) errors.push(`${fixture.id}: paired inputs do not differ`);
          try {
            if (JSON.stringify(normalizedInput(fixture.input, fixture.differs_by)) !== JSON.stringify(normalizedInput(other.input, fixture.differs_by))) errors.push(`${fixture.id}: paired inputs differ outside ${fixture.differs_by}`);
          } catch {
            errors.push(`${fixture.id}: cannot compare paired inputs`);
          }
          if (fixture.frontier === 'F2' && JSON.stringify(fixture.expect) !== JSON.stringify(other.expect)) errors.push(`${fixture.id}: F2 expectations differ`);
        }
      }
    }
  }
  for (let i = 1; i <= 10; i++) {
    const frontier = `F${i}`;
    for (const polarity of ['negative', 'twin']) {
      if (!corpus.fixtures.some((f) => f?.frontier === frontier && f.polarity === polarity)) errors.push(`${frontier}: missing ${polarity}`);
    }
  }
}
if (errors.length) {
  console.error(`Oracle golden validation failed (${errors.length}):\n${errors.join('\n')}`);
  process.exit(1);
}
console.log(`Oracle golden validation passed: ${corpus.fixtures.length} fixtures, F1..F10, unique IDs, reciprocal opposite pairs, allowed outcomes.`);
for (let i = 1; i <= 10; i++) {
  const group = corpus.fixtures.filter((f) => f.frontier === `F${i}`);
  console.log(`F${i}: ${group.filter((f) => f.polarity === 'negative').length} negative, ${group.filter((f) => f.polarity === 'twin').length} twin`);
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createChecker, parseSurface } from './oracle-dts.mjs';

// The engine type surface the corpus is checked against: the repo pin, or ORACLE_ENGINE_DTS.
const ENGINE_DTS = process.env.ORACLE_ENGINE_DTS || fileURLToPath(new URL('../js/bridge/oracle-engine-api.d.mts', import.meta.url));
const CORPUS = process.argv[2] || fileURLToPath(new URL('../fixtures/oracle-golden/v1.json', import.meta.url));
const SCHEMA = fileURLToPath(new URL('../fixtures/oracle-golden/v1.schema.json', import.meta.url));

// Server contract, not engine surface: what the MCP gateway passes and how the server refuses.
const GATEWAY_ARGS = new Set(['what', 'why', 'provenance', 'room', 'show_refs', 'idempotency_key', 'consent_room', 'consent_entry']);
const REFUSALS = { owner_consent_subject_mismatch: 403, owner_consent_already_consumed: 409, consent_consume_requires_writer: 403, mind_write_requires_person: 403, companion_prompt_is_persons: 403 };
const ROOT_TIERS = ['person', 'root_agent'];
const DELEGATED_TIERS = ['subagent', 'spawned_worker'];
const PAIR_IGNORED = ['id', 'pair', 'polarity', 'expect', 'differs_by', 'spoofed_args', 'claim'];

const errors = [];
let schema, corpus, ts;
try {
  schema = JSON.parse(readFileSync(SCHEMA, 'utf8'));
  corpus = JSON.parse(readFileSync(CORPUS, 'utf8'));
  ts = createChecker(parseSurface(readFileSync(ENGINE_DTS, 'utf8')));
} catch (error) {
  console.error(`Cannot read inputs: ${error.message}`);
  process.exit(1);
}

let surface;
try {
  const runResult = ts.alias('RunResult') ?? '';
  surface = {
    outcomeKinds: new Set([...runResult.matchAll(/readonly kind:\s*'([^']+)'/g)].map((m) => m[1])),
    tacts: new Set(ts.literals('TactId')),
    consentCodes: new Set([...(ts.alias('ConsentConsumeResult') ?? '').matchAll(/readonly code:\s*'([^']+)'/g)].map((m) => m[1])),
    tier: ts.member('ServerProvenanceEnvelope', 'tier'),
    trust: ts.member('ServerProvenanceEnvelope', 'evidenceTrust'),
    lineage: ts.member('ServerProvenanceSeat', 'lineage'),
    idempotency: ts.member('RunRequest', 'idempotencyKey'),
    sourceKind: ts.member('RunRequest', 'sourceKind'),
    epistemicStatus: ts.member('RunCommon', 'epistemicStatus'),
    role: ts.member('ModelGenerateRequest', 'role'),
  };
  if (ts.member('EngineOptions', 'consentConsumer') !== 'ConsentConsumePort') throw new Error('EngineOptions.consentConsumer is not a ConsentConsumePort');
  if (!surface.outcomeKinds.size) throw new Error('type surface lacks RunResult kinds');
  if (!surface.consentCodes.size) throw new Error('type surface lacks ConsentConsumeResult codes');
  if (!ts.literals(surface.trust).includes('relayed')) throw new Error('EvidenceTrust lacks relayed');
  for (const name of ['RunBudget', 'RunTraceSummary', 'AppliedCeiling', 'ServerOwnerConsent', 'Ceiling']) if (!ts.has(name)) throw new Error(`type surface lacks ${name}`);
} catch (error) {
  console.error(`Engine type surface ${ENGINE_DTS} is not usable: ${error.message}`);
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
  if (types.length && !types.includes(type) && !(type === 'integer' && types.includes('number'))) return fail(`expected ${types.join(' or ')}, got ${type}`);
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
  if (rule.if) {
    const trial = [];
    check(value, rule.if, path, trial);
    if (trial.length === 0 && rule.then) check(value, rule.then, path, issues);
  }
}

function diffPaths(a, b, path, out) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  const objects = [a, b].every((v) => v !== null && typeof v === 'object');
  if (objects && Array.isArray(a) === Array.isArray(b) && (!Array.isArray(a) || a.length === b.length)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) diffPaths(a[key], b[key], path ? `${path}.${key}` : key, out);
  } else out.push(path);
  return out;
}

const pairView = (fixture) => Object.fromEntries(Object.entries(fixture).filter(([key]) => !PAIR_IGNORED.includes(key)));

function checkFixture(f) {
  const err = (message) => errors.push(`${f.id}: ${message}`);
  const { call, envelope, model_stub: stubs, budget } = f.input;
  const { expect } = f;
  const layers = new Set(f.layer);
  const args = call.arguments;
  const spoofed = new Set(f.spoofed_args ?? []);
  const surfaceIssues = [];
  const at = (path) => `${f.id}.${path}`;

  if (!f.id.startsWith(`${f.frontier}-${f.polarity === 'negative' ? 'neg' : 'twin'}-`)) err('id does not match frontier and polarity');

  ts.check(envelope.tier, surface.tier, at('input.envelope.tier'), surfaceIssues);
  ts.check(envelope.evidence_trust, surface.trust, at('input.envelope.evidence_trust'), surfaceIssues);
  ts.check(envelope.lineage, surface.lineage, at('input.envelope.lineage'), surfaceIssues);
  ts.check(envelope.idempotency_key, surface.idempotency, at('input.envelope.idempotency_key'), surfaceIssues);
  if (envelope.consent !== null) ts.check(envelope.consent, 'ServerOwnerConsent', at('input.envelope.consent'), surfaceIssues);
  ts.check(budget, 'RunBudget', at('input.budget'), surfaceIssues);
  stubs.forEach((stub, i) => ts.check(stub.role, surface.role, at(`input.model_stub[${i}].role`), surfaceIssues));
  const { appliedCeilings, ...summary } = expect.traceSummary;
  ts.check(summary, 'RunTraceSummary', at('expect.traceSummary'), surfaceIssues, true);
  if (appliedCeilings !== undefined) ts.check(appliedCeilings, 'readonly AppliedCeiling[]', at('expect.traceSummary.appliedCeilings'), surfaceIssues);
  ts.check(expect.ceiling, 'Ceiling', at('expect.ceiling'), surfaceIssues);
  if ('epistemicStatus' in expect) ts.check(expect.epistemicStatus, surface.epistemicStatus, at('expect.epistemicStatus'), surfaceIssues);
  if ('sourceKind' in expect) ts.check(expect.sourceKind, surface.sourceKind, at('expect.sourceKind'), surfaceIssues);
  errors.push(...surfaceIssues);

  for (const tact of expect.traceSummary.tactsExecuted) if (!surface.tacts.has(tact)) err(`${tact} is not a TactId`);
  if (expect.outcome_kind !== undefined && !surface.outcomeKinds.has(expect.outcome_kind)) err(`outcome_kind ${expect.outcome_kind} is not a RunResult kind`);
  if (expect.outcome_kind === undefined && expect.http === undefined) err('expect needs outcome_kind or http');
  if (expect.http && !layers.has('api') && !layers.has('gateway')) err('http expectation without an api or gateway layer');
  if (expect.outcome_kind === undefined && !layers.has('api') && !layers.has('gateway')) err('engine or bridge fixture without outcome_kind');
  if (expect.unexecutedImperatives && expect.outcome_kind !== 'asserted') err('unexecutedImperatives belongs to the asserted result');
  if (summary.provenanceTier !== undefined && summary.provenanceTier !== envelope.tier) err('traceSummary.provenanceTier differs from envelope.tier');

  if (ROOT_TIERS.includes(envelope.tier) && envelope.lineage.length) err(`${envelope.tier} is a root seat; lineage must be []`);
  if (DELEGATED_TIERS.includes(envelope.tier) && !envelope.lineage.length) err(`${envelope.tier} needs ancestor seats in lineage`);
  if (layers.has('gateway') && envelope.evidence_trust !== 'relayed') err('the gateway stamps evidence_trust relayed');
  if (envelope.evidence_trust !== 'relayed' && !layers.has('bridge')) err(`${envelope.evidence_trust} only on bridge-layer fixtures`);
  if (expect.sourceKind === 'harness_attested_independent' && envelope.evidence_trust === 'relayed') err('harness_attested_independent under a relayed envelope');

  if (call.tool === 'iskron_oracle') {
    for (const key of ['what', 'why', 'provenance']) if (typeof args[key] !== 'string' || !args[key]) err(`iskron_oracle call lacks ${key}`);
    if (layers.has('gateway') || layers.has('api')) {
      for (const key of Object.keys(args)) if (!spoofed.has(key) && !GATEWAY_ARGS.has(key)) err(`argument ${key} does not pass the gateway`);
    }
  }
  for (const key of spoofed) if (!(key in args)) err(`spoofed_args names absent argument ${key}`);
  if (f.frontier === 'F2' && f.polarity === 'negative' && !spoofed.size) err('F2 negative must list spoofed_args');
  if (spoofed.size && !(f.frontier === 'F2' && f.polarity === 'negative')) err('spoofed_args only on F2 negatives');

  const consent = envelope.consent;
  if (consent && (args.consent_room !== consent.room || args.consent_entry !== consent.entry)) err('consent_room/consent_entry do not reference envelope.consent');
  if (!consent && ('consent_room' in args || 'consent_entry' in args)) err('consent reference without envelope.consent');
  if ('consent_consumer' in f.input && (!layers.has('engine') || !consent)) err('consent_consumer needs the engine layer and a consent');
  if (expect.result_code !== undefined && !['failed', 'unsupported', 'cancelled'].includes(expect.outcome_kind)) err('result_code without a failing outcome');
  if (expect.result_code === 'consent_consumer_unavailable' && (expect.outcome_kind !== 'failed' || f.input.consent_consumer !== null)) err('consent_consumer_unavailable needs a failed outcome and no consumer');

  if (expect.http) {
    if (!(expect.http.code in REFUSALS)) err(`http code ${expect.http.code} is not a server refusal`);
    else if (REFUSALS[expect.http.code] !== expect.http.status) err(`${expect.http.code} is ${REFUSALS[expect.http.code]}, not ${expect.http.status}`);
    if (expect.http.code.startsWith('owner_consent_') && !surface.consentCodes.has(expect.http.code)) err(`${expect.http.code} is not a ConsentConsumeResult code`);
    const status = { owner_consent_subject_mismatch: 'rejected_mismatch', owner_consent_already_consumed: 'rejected_already_consumed' }[expect.http.code];
    if (status && layers.has('engine') && summary.consentStatus !== status) err(`engine consentStatus must be ${status}`);
  }
  if (f.frontier === 'F3' && f.polarity === 'negative') {
    if (!expect.verbatim_quote) err('F3 negative must carry verbatim_quote');
    else if (expect.verbatim_quote !== consent?.verbatimText) err('verbatim_quote differs from the consent verbatimText');
  }
  if (f.frontier === 'F9' && f.polarity === 'negative' && summary.validation.retriesUsed !== 1) err('F9 negative must retry exactly once');
}

check(corpus, schema, '$', errors);
const fixtures = Array.isArray(corpus.fixtures) ? corpus.fixtures : [];
if (!errors.length) {
  const byId = new Map();
  for (const f of fixtures) {
    if (byId.has(f.id)) errors.push(`Duplicate id: ${f.id}`);
    byId.set(f.id, f);
    checkFixture(f);
  }
  for (const f of fixtures) {
    const other = byId.get(f.pair[0]);
    if (!other) {
      errors.push(`${f.id}: unknown pair ${f.pair[0]}`);
      continue;
    }
    if (other.frontier !== f.frontier || other.polarity === f.polarity) errors.push(`${f.id}: invalid opposite pair ${other.id}`);
    if (other.pair[0] !== f.id) errors.push(`${f.id}: pair ${other.id} is not reciprocal`);
    if (other.differs_by !== f.differs_by) errors.push(`${f.id}: pair names a different differs_by`);
    if (f.polarity !== 'negative') continue;
    const target = `input.${f.differs_by}`;
    const paths = diffPaths(pairView(f), pairView(other), '', []);
    if (!paths.length) errors.push(`${f.id}: pair does not differ`);
    for (const path of paths) if (path !== target && !path.startsWith(`${target}.`)) errors.push(`${f.id}: pair differs at ${path}, outside ${target}`);
    if (f.frontier === 'F2') {
      if (JSON.stringify(f.expect) !== JSON.stringify(other.expect)) errors.push(`${f.id}: F2 expectations differ from the twin`);
      const extra = new Set(paths.map((path) => path.split('.')[3]).filter(Boolean));
      if (!paths.every((path) => path.startsWith('input.call.arguments.')) || [...extra].sort().join() !== [...(f.spoofed_args ?? [])].sort().join()) errors.push(`${f.id}: pair must differ exactly by spoofed_args`);
    }
    if (f.expect.http?.code === 'companion_prompt_is_persons') {
      const companion = (x) => x.input.graph_before.some((node) => node.attrs?.slice === 'companion');
      if (!companion(f) || !companion(other)) errors.push(`${f.id}: Companion prompt node with attrs.slice companion is missing`);
      if (f.input.envelope.tier !== 'root_agent' || other.input.envelope.tier !== 'person') errors.push(`${f.id}: Companion pair must be root_agent against person`);
    }
  }
  for (let i = 1; i <= 10; i++) {
    for (const polarity of ['negative', 'twin']) if (!fixtures.some((f) => f.frontier === `F${i}` && f.polarity === polarity)) errors.push(`F${i}: missing ${polarity}`);
  }
}

if (errors.length) {
  console.error(`Oracle golden validation failed (${errors.length}):\n${errors.join('\n')}`);
  process.exit(1);
}
console.log(`Oracle golden validation passed: ${fixtures.length} fixtures against ${ENGINE_DTS}; pairs differ only at differs_by.`);
for (let i = 1; i <= 10; i++) {
  const group = fixtures.filter((f) => f.frontier === `F${i}`);
  console.log(`F${i}: ${group.filter((f) => f.polarity === 'negative').length} negative, ${group.filter((f) => f.polarity === 'twin').length} twin`);
}

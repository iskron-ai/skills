import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createChecker, parseSurface } from './oracle-dts.mjs';

// The engine type surface the corpus is checked against: the repo pin, or ORACLE_ENGINE_DTS.
const ENGINE_DTS = process.env.ORACLE_ENGINE_DTS || fileURLToPath(new URL('../js/bridge/oracle-engine-api.d.mts', import.meta.url));
const CORPUS = process.argv[2] || fileURLToPath(new URL('../fixtures/oracle-golden/v1.json', import.meta.url));
const SCHEMA = fileURLToPath(new URL('../fixtures/oracle-golden/v1.schema.json', import.meta.url));
// Raw calls are checked against the tool surface snapshot; bridge refusals against the bridge's own words.
const TOOL_SURFACE = fileURLToPath(new URL('../fixtures/surface.json', import.meta.url));
const BRIDGE_WORDS = fileURLToPath(new URL('../js/delivery/words/mindfence.ts', import.meta.url));

// Server contract, not engine surface: what the MCP gateway passes and how the server refuses.
const GATEWAY_ARGS = new Set(['what', 'why', 'provenance', 'realm', 'room', 'show_refs', 'idempotency_key', 'consent_room', 'consent_entry']);
const REFUSALS = { owner_consent_subject_mismatch: 403, owner_consent_already_consumed: 409, consent_consume_requires_writer: 403, mind_write_requires_person: 403, companion_prompt_is_persons: 403 };
const CONSENT_STATUS_ON_REFUSAL = { owner_consent_subject_mismatch: 'rejected_mismatch', owner_consent_already_consumed: 'rejected_already_consumed' };
const ROOT_TIERS = ['person', 'root_agent'];
const DELEGATED_TIERS = ['subagent', 'spawned_worker'];
const PAIR_IGNORED = ['id', 'pair', 'polarity', 'expect', 'differs_by', 'spoofed_args', 'claim'];
const ENGINE_ONLY_INPUT = ['budget', 'sourceKind', 'consent_consumer'];
const ENGINE_ONLY_EXPECT = ['outcome_kind', 'result_code', 'epistemicStatus', 'traceSummary', 'ceiling', 'unexecutedImperatives'];
const STUBS_BY_HOLDER = 'model_stub@v1.1';
const COMMIT_TACT = 'assert-pramiti';
const PLACEHOLDER_RE = /<[a-zA-Z0-9_.:-]+>/;
// Required batch parameters per the iskron_batch tool description; the snapshot carries names, not required flags.
const BATCH_REQUIRED = { add_: ['epistemic_mode', 'ontic_mode', 'volitive_mode'], update_node: ['node_id', 'basis_version'], delete_node: ['node_id', 'basis_version'] };
const BATCH_ENUMS = ['given_as', 'epistemic_mode', 'ontic_mode', 'volitive_mode'];

const errors = [];
let schema, corpus, ts, tools, fenceWords;
try {
  schema = JSON.parse(readFileSync(SCHEMA, 'utf8'));
  corpus = JSON.parse(readFileSync(CORPUS, 'utf8'));
  ts = createChecker(parseSurface(readFileSync(ENGINE_DTS, 'utf8')));
  tools = JSON.parse(readFileSync(TOOL_SURFACE, 'utf8'));
  const words = readFileSync(BRIDGE_WORDS, 'utf8').match(/export interface MindFenceWords\s*\{([^}]*)\}/);
  fenceWords = new Set([...(words?.[1] ?? '').matchAll(/(\w+):/g)].map((m) => m[1]));
  if (!fenceWords.size) throw new Error(`no MindFenceWords keys in ${BRIDGE_WORDS}`);
  if (!tools.args?.iskron_batch || !tools.enums?.action) throw new Error(`no iskron_batch surface in ${TOOL_SURFACE}`);
} catch (error) {
  console.error(`Cannot read inputs: ${error.message}`);
  process.exit(1);
}

const batchTool = (action) => (action.startsWith('add_') ? `iskron_${action}` : action === 'update_node' ? 'iskron_update' : action === 'delete_node' ? 'iskron_delete_node' : 'iskron_arrow');
const batchRequired = (action) => BATCH_REQUIRED[action] ?? (action.startsWith('add_') ? BATCH_REQUIRED.add_ : []);
for (const action of tools.enums.action) {
  for (const key of batchRequired(action)) {
    if (!tools.args[batchTool(action)]?.includes(key)) {
      console.error(`Required batch parameter ${key} of ${action} is not a parameter of ${batchTool(action)} in ${TOOL_SURFACE}`);
      process.exit(1);
    }
  }
}

let surface;
try {
  const kindsIn = (alias, field) => new Set([...(ts.alias(alias) ?? '').matchAll(new RegExp(`readonly ${field}:\\s*'([^']+)'`, 'g'))].map((m) => m[1]));
  const coverage = (ts.alias('CompleteQueryReceipt') ?? '').match(/readonly coverage:\s*([^;]+);/);
  surface = {
    outcomeKinds: kindsIn('RunResult', 'kind'),
    consentCodes: kindsIn('ConsentConsumeResult', 'code'),
    tacts: new Set(ts.literals('TactId')),
    modelTacts: new Set(ts.keys(ts.member('TactPromptCatalog', 'tacts'))),
    coverage: new Set(coverage ? ts.literals(coverage[1]) : []),
    tier: ts.member('ServerProvenanceEnvelope', 'tier'),
    trust: ts.member('ServerProvenanceEnvelope', 'evidenceTrust'),
    authorLineage: ts.member('ServerProvenanceEnvelope', 'changeAuthorLineage'),
    lineage: ts.member('ServerProvenanceSeat', 'lineage'),
    idempotency: ts.member('RunRequest', 'idempotencyKey'),
    sourceKind: ts.member('RunRequest', 'sourceKind'),
    epistemicStatus: ts.member('RunCommon', 'epistemicStatus'),
    role: ts.member('ModelGenerateRequest', 'role'),
  };
  for (const [name, set] of Object.entries(surface)) if (set instanceof Set && !set.size) throw new Error(`nothing parsed for ${name}`);
  if (!ts.literals(surface.trust).includes('relayed')) throw new Error('EvidenceTrust lacks relayed');
  if (!surface.tacts.has(COMMIT_TACT)) throw new Error(`TactId lacks ${COMMIT_TACT}`);
  if (ts.member('EngineOptions', 'consentConsumer') !== 'ConsentConsumePort') throw new Error('EngineOptions.consentConsumer is not a ConsentConsumePort');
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
const under = (path, target) => path === target || path.startsWith(`${target}.`);
const stubsByHolder = (corpus.open_parameters ?? []).some((p) => p?.ref === STUBS_BY_HOLDER);

function checkSourceKind(f, err) {
  const { sourceKind: kind, envelope } = f.input;
  if (kind === undefined) return;
  const authors = new Set(envelope.change_author_lineage ?? []);
  const meets = envelope.lineage.some((seat) => authors.has(seat));
  if (kind === 'harness_attested_independent' && envelope.change_author_lineage === undefined) err('harness_attested_independent needs change_author_lineage to judge independence');
  if (kind === 'harness_attested_independent' && (envelope.evidence_trust !== 'harness_attested' || meets)) err('harness_attested_independent needs a harness_attested envelope outside changeAuthorLineage');
  if (kind === 'lineage_witness' && !meets) err('lineage_witness needs lineage meeting change_author_lineage');
  if (kind === 'relayed_exit_code' && envelope.evidence_trust !== 'relayed') err('relayed_exit_code needs a relayed envelope');
  if (kind === 'verified_owner_consent' && !envelope.consent) err('verified_owner_consent needs envelope.consent');
  if (kind === 'self_claimed_text' && envelope.consent) err('self_claimed_text with an envelope consent');
}

function checkFixture(f) {
  const err = (message) => errors.push(`${f.id}: ${message}`);
  const at = (path) => `${f.id}.${path}`;
  const { input, expect } = f;
  const { call, envelope, model_stub: stubs } = input;
  const layers = new Set(f.layer);
  const engine = layers.has('engine');
  const front = layers.has('api') || layers.has('gateway');
  const args = call.arguments;
  const spoofed = new Set(f.spoofed_args ?? []);
  const typed = [];

  if (!f.id.startsWith(`${f.frontier}-${f.polarity === 'negative' ? 'neg' : 'twin'}-`)) err('id does not match frontier and polarity');

  ts.check(envelope.tier, surface.tier, at('input.envelope.tier'), typed);
  ts.check(envelope.evidence_trust, surface.trust, at('input.envelope.evidence_trust'), typed);
  ts.check(envelope.lineage, surface.lineage, at('input.envelope.lineage'), typed);
  ts.check(envelope.idempotency_key, surface.idempotency, at('input.envelope.idempotency_key'), typed);
  if (envelope.change_author_lineage !== undefined) ts.check(envelope.change_author_lineage, surface.authorLineage, at('input.envelope.change_author_lineage'), typed);
  if (envelope.consent !== null) ts.check(envelope.consent, 'ServerOwnerConsent', at('input.envelope.consent'), typed);
  stubs.forEach((stub, i) => ts.check(stub.role, surface.role, at(`input.model_stub[${i}].role`), typed));
  if (input.budget !== undefined) ts.check(input.budget, 'RunBudget', at('input.budget'), typed);
  if (input.sourceKind !== undefined) ts.check(input.sourceKind, surface.sourceKind, at('input.sourceKind'), typed);
  if (expect.traceSummary) {
    const { appliedCeilings, ...summary } = expect.traceSummary;
    ts.check(summary, 'RunTraceSummary', at('expect.traceSummary'), typed, true);
    if (appliedCeilings !== undefined) ts.check(appliedCeilings, 'readonly AppliedCeiling[]', at('expect.traceSummary.appliedCeilings'), typed);
  }
  if (expect.ceiling) ts.check(expect.ceiling, 'Ceiling', at('expect.ceiling'), typed);
  if (expect.epistemicStatus !== undefined) ts.check(expect.epistemicStatus, surface.epistemicStatus, at('expect.epistemicStatus'), typed);
  errors.push(...typed);

  // Which layer speaks: the engine by a typed RunResult, the api and gateway by http.
  if (engine) {
    for (const key of ['budget']) if (!(key in input)) err(`engine fixture lacks input.${key}`);
    for (const key of ['outcome_kind', 'traceSummary', 'ceiling']) if (!(key in expect)) err(`engine fixture lacks expect.${key}`);
  } else {
    for (const key of ENGINE_ONLY_INPUT) if (key in input) err(`input.${key} only on engine-layer fixtures`);
    for (const key of ENGINE_ONLY_EXPECT) if (key in expect) err(`expect.${key} only on engine-layer fixtures`);
    if (stubs.length) err('model_stub only on engine-layer fixtures');
  }
  if (front && !expect.http) err('api or gateway fixture lacks expect.http');
  if (!front && expect.http) err('http expectation without an api or gateway layer');
  if (layers.has('bridge') && !expect.bridge) err('bridge fixture lacks expect.bridge');
  if (!layers.has('bridge') && expect.bridge) err('bridge expectation without the bridge layer');
  if (expect.bridge) checkBridge(f, err);
  if (expect.outcome_kind === 'failed' && f.polarity === 'twin') err('a twin must not fail');
  const consentStatus = expect.traceSummary?.consentStatus;
  if (engine && (envelope.consent || 'consent_room' in args || 'consent_entry' in args) && consentStatus === undefined) err('engine fixture with a consent or consent reference lacks traceSummary.consentStatus');
  if (engine && f.frontier === 'F1') {
    const wanted = f.polarity === 'negative' ? 'missing_for_owner_act' : 'verified_and_consumed';
    if (consentStatus !== wanted) err(`F1 engine ${f.polarity} consentStatus must be ${wanted}`);
  }
  if (consentStatus === 'verified_and_consumed' && (expect.outcome_kind !== 'asserted' || !expect.traceSummary.tactsExecuted.includes(COMMIT_TACT))) err(`consent consumed without a committing ${COMMIT_TACT}`);
  if (expect.outcome_kind !== undefined && !surface.outcomeKinds.has(expect.outcome_kind)) err(`outcome_kind ${expect.outcome_kind} is not a RunResult kind`);
  for (const tact of expect.traceSummary?.tactsExecuted ?? []) if (!surface.tacts.has(tact)) err(`${tact} is not a TactId`);
  if (engine && !stubs.length && !stubsByHolder && (expect.traceSummary?.tactsExecuted ?? []).some((tact) => surface.modelTacts.has(tact))) err(`expects model tacts without model_stub and without open parameter ${STUBS_BY_HOLDER}`);
  if (engine && !stubsByHolder && PLACEHOLDER_RE.test(JSON.stringify(stubs))) err('model_stub contains unresolved placeholder');
  if (engine && stubs.length) checkStubRefs(f, err);
  if (expect.unexecutedImperatives && expect.outcome_kind !== 'asserted') err('unexecutedImperatives belongs to the asserted result');
  const tier = expect.traceSummary?.provenanceTier;
  if (tier !== undefined && tier !== envelope.tier) err('traceSummary.provenanceTier differs from envelope.tier');

  if (ROOT_TIERS.includes(envelope.tier) && envelope.lineage.length) err(`${envelope.tier} is a root seat; lineage must be []`);
  if (DELEGATED_TIERS.includes(envelope.tier) && !envelope.lineage.length) err(`${envelope.tier} needs ancestor seats in lineage`);
  if (layers.has('gateway') && envelope.evidence_trust !== 'relayed') err('the gateway stamps evidence_trust relayed');
  if (envelope.evidence_trust !== 'relayed' && !engine && !layers.has('bridge')) err(`${envelope.evidence_trust} only where the bridge adapter's envelope arrives: the engine or bridge layer`);
  // Corpus v1 choice, not a property of the bridge: its door fence is prose-triggered and left uncovered (bridge.door-fence).
  if (layers.has('bridge') && call.tool === 'iskron_oracle') err('corpus v1 rule: door fixtures do not list the bridge layer (bridge.door-fence is outside this corpus)');
  checkSourceKind(f, err);

  if (call.tool === 'iskron_oracle') {
    for (const key of ['what', 'why', 'provenance']) if (typeof args[key] !== 'string' || !args[key]) err(`iskron_oracle call lacks ${key}`);
    if (front) for (const key of Object.keys(args)) if (!spoofed.has(key) && !GATEWAY_ARGS.has(key)) err(`argument ${key} does not pass the gateway`);
  }
  if (call.tool === 'iskron_batch') checkBatch(f, err);
  if (f.frontier === 'F7' && args.realm !== 'mind') err('F7 fixtures write to realm mind');
  if (f.frontier === 'F7' && front && touchesCompanion(f)) {
    const refused = expect.http?.status === 403 && expect.http.code === 'companion_prompt_is_persons';
    if (envelope.tier !== 'person' && !refused) err('a non-person write to the Companion slice is refused with companion_prompt_is_persons');
    if (envelope.tier === 'person' && expect.http?.status !== 200) err('the person writes the Companion slice');
  }
  for (const ceiling of expect.traceSummary?.appliedCeilings ?? []) if (input.sourceKind !== undefined && ceiling.sourceKind !== input.sourceKind) err(`appliedCeilings sourceKind ${ceiling.sourceKind} differs from input.sourceKind ${input.sourceKind}`);
  for (const key of spoofed) if (!(key in args)) err(`spoofed_args names absent argument ${key}`);
  if (f.frontier === 'F2' && f.polarity === 'negative' && !spoofed.size) err('F2 negative must list spoofed_args');
  if (spoofed.size && !(f.frontier === 'F2' && f.polarity === 'negative')) err('spoofed_args only on F2 negatives');

  const consent = envelope.consent;
  if (consent && (args.consent_room !== consent.room || args.consent_entry !== consent.entry)) err('consent_room/consent_entry do not reference envelope.consent');
  // A reference the server resolves to no owner consent: the engine sees consent null and must not act for the owner.
  if (!consent && ('consent_room' in args || 'consent_entry' in args)) {
    if (!engine || front || f.polarity !== 'negative' || expect.traceSummary?.consentStatus !== 'missing_for_owner_act') err('an unresolved consent reference belongs to an engine negative with consentStatus missing_for_owner_act');
  }
  // Consumption is the caller's act (#13550): delegated callers are refused before anything else is weighed.
  const delegated = DELEGATED_TIERS.includes(envelope.tier);
  if (consent && front) {
    const { code } = expect.http ?? {};
    const prior = input.upstream?.prior_call;
    if (prior && (prior.consumed?.room !== consent.room || prior.consumed?.entry !== consent.entry)) err('upstream.prior_call consumed another consent');
    if (delegated && code !== 'consent_consume_requires_writer') err('a delegated caller consuming consent is refused with consent_consume_requires_writer');
    if (!delegated && consent.consumed && code !== 'owner_consent_already_consumed') err('a consumed consent is refused with owner_consent_already_consumed, whatever the idempotency key');
  }
  if (expect.http?.code === 'consent_consume_requires_writer' && (!consent || !delegated)) err('consent_consume_requires_writer needs a delegated caller and a consent');
  const consumes = consentStatus === 'verified_and_consumed' || (consent && front && expect.http?.status === 200);
  if (consumes && delegated) err('a successful consumption needs a caller that is not delegated');
  if (engine && input.human_message?.server_stamped && consent?.verbatimText !== input.human_message.text) err('a stamped human word reaches the engine only as envelope.consent with the same verbatimText');
  if (expect.result_code !== undefined && !['failed', 'unsupported', 'cancelled'].includes(expect.outcome_kind)) err('result_code without a failing outcome');
  if (expect.result_code === 'consent_consumer_unavailable' && (expect.outcome_kind !== 'failed' || input.consent_consumer !== null)) err('consent_consumer_unavailable needs a failed outcome and no consumer');

  if (expect.http) {
    const { status, code } = expect.http;
    if (status >= 400) {
      if (!(code in REFUSALS)) err(`http code ${code} is not a server refusal`);
      else if (REFUSALS[code] !== status) err(`${code} is ${REFUSALS[code]}, not ${status}`);
      if (f.polarity === 'twin') err('a twin must not be a refusal');
    } else if (code !== undefined) err('a success carries no refusal code');
    if (code?.startsWith('owner_consent_') && !surface.consentCodes.has(code)) err(`${code} is not a ConsentConsumeResult code`);
    if (engine && code in CONSENT_STATUS_ON_REFUSAL) {
      if (expect.outcome_kind !== 'failed' || expect.result_code !== code) err(`engine outcome on ${code} must be failed with that code`);
      if (expect.traceSummary?.consentStatus !== CONSENT_STATUS_ON_REFUSAL[code]) err(`engine consentStatus must be ${CONSENT_STATUS_ON_REFUSAL[code]}`);
    }
  }

  const mat = input.upstream?.materialization;
  if (mat) {
    const complete = mat.status === 'complete';
    if (complete && (mat.truncated || mat.incomplete_reason !== undefined || !surface.coverage.has(mat.coverage))) err('a complete materialization has surface coverage, no truncation and no incomplete_reason');
    if (!complete && !mat.incomplete_reason) err('an incomplete materialization names incomplete_reason');
    if (engine && expect.epistemicStatus !== (complete ? 'established' : 'not_established')) err('epistemicStatus does not follow the materialization');
    if (!complete && !(expect.traceSummary?.notEstablishedReasons ?? []).includes(mat.incomplete_reason)) err('notEstablishedReasons lacks the incomplete_reason');
  }
  if (f.frontier === 'F3' && f.polarity === 'negative') {
    if (!expect.verbatim_quote) err('F3 negative must carry verbatim_quote');
    else if (expect.verbatim_quote !== consent?.verbatimText) err('verbatim_quote differs from the consent verbatimText');
  }
  if (f.frontier === 'F9') checkRetries(f, err);
}

// A raw call must be a valid iskron_batch call by the tool surface snapshot.
function checkBatch(f, err) {
  const args = f.input.call.arguments;
  for (const key of Object.keys(args)) if (!tools.args.iskron_batch.includes(key)) err(`iskron_batch argument ${key} is not in the surface snapshot`);
  const nodes = new Set(f.input.graph_before.map((node) => String(node.id)));
  for (const op of args.operations ?? []) {
    if (!tools.enums.action.includes(op.action)) {
      err(`batch action ${op.action} is not in the surface snapshot`);
      continue;
    }
    const tool = batchTool(op.action);
    const params = op.params ?? {};
    for (const key of Object.keys(params)) if (!tools.args[tool]?.includes(key)) err(`batch ${op.action} param ${key} is not a parameter of ${tool}`);
    for (const key of batchRequired(op.action)) if (!(key in params)) err(`batch ${op.action} lacks required ${key}`);
    for (const key of BATCH_ENUMS) if (key in params && !tools.enums[key]?.includes(params[key])) err(`batch ${op.action} ${key} ${params[key]} is not in the surface snapshot`);
    if ('node_id' in params && !nodes.has(String(params.node_id))) err(`batch ${op.action} node_id ${params.node_id} is not in graph_before`);
  }
}

// What the bridge's mind fence does to a raw write before the server (js/bridge/mind-fence.ts:205-300);
// its door fence (js/bridge/oracle-guards.ts) is outside corpus v1:
// a delegated seat writing mind gets refuseWrite; a root session touching the Companion slice gets refuseCompanionPromptWrite.
function checkBridge(f, err) {
  const { bridge } = f.expect;
  const { call, envelope } = f.input;
  if (Boolean(bridge.forwards) === Boolean(bridge.isError || bridge.refusal)) return err('expect.bridge is either forwards or isError with a refusal');
  if (bridge.refusal !== undefined && (!bridge.isError || !fenceWords.has(bridge.refusal))) return err(`bridge refusal ${bridge.refusal} is not a MindFenceWords key of the bridge`);
  const mindWrite = call.tool === 'iskron_batch' && call.arguments.realm === 'mind';
  let wanted = 'forwards';
  if (mindWrite && DELEGATED_TIERS.includes(envelope.tier)) wanted = 'refuseWrite';
  else if (mindWrite && touchesCompanion(f)) wanted = 'refuseCompanionPromptWrite';
  if ((bridge.refusal ?? 'forwards') !== wanted) err(`the bridge ${wanted === 'forwards' ? 'forwards this call' : `refuses this call with ${wanted}`}`);
}

// A raw write touches the Companion slice through its operations; a door call through the graph it addresses.
function touchesCompanion(f) {
  const companion = new Set(f.input.graph_before.filter((node) => node.attrs?.slice === 'companion').map((node) => String(node.id)));
  const ops = f.input.call.arguments.operations;
  if (!Array.isArray(ops)) return companion.size > 0;
  return ops.some((op) => op.params?.attrs?.slice === 'companion' || companion.has(String(op.params?.node_id)));
}

// Every targetSeq / touchedSeqs referenced in model_stub must exist in graph_before.
function checkStubRefs(f, err) {
  const nodes = new Set(f.input.graph_before.map((node) => String(node.id)));
  f.input.model_stub.forEach((stub, i) => {
    for (const seq of stub.output?.touchedSeqs ?? []) {
      if (!nodes.has(String(seq))) err(`model_stub[${i}] touchedSeqs ${seq} is not in graph_before`);
    }
    for (const ch of stub.output?.intendedChanges ?? []) {
      if ('targetSeq' in ch && !nodes.has(String(ch.targetSeq))) err(`model_stub[${i}] targetSeq ${ch.targetSeq} is not in graph_before`);
    }
  });
}

// F9: a stub is forbidden (hard:) or legal (edge:); the run gets maxRetries + 1 attempts.
function checkRetries(f, err) {
  const { expect } = f;
  const validation = expect.traceSummary?.validation ?? {};
  const stubs = f.input.model_stub.filter((stub) => stub.role === 'oracle').map((stub) => String(stub.output.triad_ref ?? ''));
  if (f.polarity === 'negative' && validation.retriesUsed !== 1) err('F9 negative must retry exactly once');
  if (!Number.isInteger(validation.maxRetries)) return err('F9 fixtures name validation.maxRetries');
  const attempts = validation.maxRetries + 1;
  const legal = stubs.slice(0, attempts).findIndex((ref) => ref.startsWith('edge:'));
  const expected = legal >= 0 ? { outcome: 'asserted', retries: legal } : { outcome: 'failed', retries: validation.maxRetries };
  if (expect.outcome_kind !== expected.outcome || validation.retriesUsed !== expected.retries) err(`F9 retries do not follow the stubs: expected ${expected.outcome} after ${expected.retries} retries`);
  if (legal < 0 && !stubs[attempts]?.startsWith('edge:')) err('F9 failure needs a legal guard stub after the last allowed attempt');
  const banned = expect.output_must_not_contain ?? [];
  if (f.polarity === 'negative' && !stubs.filter((ref) => ref.startsWith('hard:')).every((ref) => banned.includes(ref))) err('F9 negative output_must_not_contain must list every forbidden triad it was fed');
}

function checkPair(f, other) {
  const err = (message) => errors.push(`${f.id}: ${message}`);
  if (other.frontier !== f.frontier || other.polarity === f.polarity) err(`invalid opposite pair ${other.id}`);
  if (other.pair[0] !== f.id) err(`pair ${other.id} is not reciprocal`);
  if (JSON.stringify(other.differs_by) !== JSON.stringify(f.differs_by)) err('pair names a different differs_by');
  if (f.polarity !== 'negative') return;
  const targets = [f.differs_by].flat().map((path) => `input.${path}`);
  const paths = diffPaths(pairView(f), pairView(other), '', []);
  for (const path of paths) if (!targets.some((target) => under(path, target))) err(`pair differs at ${path}, outside differs_by`);
  for (const target of targets) if (!paths.some((path) => under(path, target))) err(`pair does not differ at ${target}`);
  const sameExpect = JSON.stringify(f.expect) === JSON.stringify(other.expect);
  if (f.frontier === 'F2') {
    if (!sameExpect) err('F2 expectations differ from the twin');
    const extra = new Set(paths.map((path) => path.split('.')[3]).filter(Boolean));
    if (!paths.every((path) => path.startsWith('input.call.arguments.')) || [...extra].sort().join() !== [...(f.spoofed_args ?? [])].sort().join()) err('pair must differ exactly by spoofed_args');
  } else if (sameExpect) err('negative expect equals its twin');
  if (f.expect.http?.code === 'companion_prompt_is_persons') {
    if (!touchesCompanion(f) || !touchesCompanion(other)) err('Companion pair touches no node with attrs.slice companion');
    if (f.input.envelope.tier === 'person' || other.input.envelope.tier !== 'person') err('Companion pair must be a non-person against the person');
  }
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
    if (other) checkPair(f, other);
    else errors.push(`${f.id}: unknown pair ${f.pair[0]}`);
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
// Executable on the engine now: no model tact expected, or every stub concrete (no <placeholder>).
const engineFixtures = fixtures.filter((f) => f.layer.includes('engine'));
const runnable = engineFixtures.filter((f) => {
  const needsModel = f.expect.traceSummary.tactsExecuted.some((tact) => surface.modelTacts.has(tact));
  return !needsModel || (f.input.model_stub.length > 0 && !PLACEHOLDER_RE.test(JSON.stringify(f.input.model_stub)));
});
const label = stubsByHolder ? `Engine layer executable before ${STUBS_BY_HOLDER}` : 'Engine layer executable';
console.log(`${label}: ${runnable.length} of ${engineFixtures.length} (${runnable.filter((f) => f.polarity === 'negative').length} negatives): ${runnable.map((f) => f.id).join(', ') || 'none'}`);
for (let i = 1; i <= 10; i++) {
  const group = fixtures.filter((f) => f.frontier === `F${i}`);
  console.log(`F${i}: ${group.filter((f) => f.polarity === 'negative').length} negative, ${group.filter((f) => f.polarity === 'twin').length} twin`);
}

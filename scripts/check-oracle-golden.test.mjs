// Planted-defect probes for check-oracle-golden.mjs: each copy of the corpus
// carries one defect and must be refused with its own message; the corpus
// itself must pass. Copies live in a temp directory removed on exit.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const validator = fileURLToPath(new URL('./check-oracle-golden.mjs', import.meta.url));
const corpus = JSON.parse(readFileSync(new URL('../fixtures/oracle-golden/v1.json', import.meta.url), 'utf8'));
const byId = (copy, id) => copy.fixtures.find((f) => f.id === id);

const probes = [
  ['negative expect copied from its twin', 'negative expect equals its twin', (c) => { byId(c, 'F8-neg-1').expect = structuredClone(byId(c, 'F8-twin-1').expect); }],
  ['twin carries a refusal', 'a twin must not be a refusal', (c) => { byId(c, 'F7-twin-1').expect.http = { status: 403, code: 'mind_write_requires_person' }; }],
  ['idempotency_key with a space', 'idempotency_key: pattern mismatch', (c) => { byId(c, 'F2-twin-1').input.envelope.idempotency_key = 'f2 1'; }],
  ['idempotency_key not ASCII', 'idempotency_key: pattern mismatch', (c) => { byId(c, 'F2-twin-1').input.envelope.idempotency_key = 'f2-ключ'; }],
  ['upstream outside the schema', 'unexpected timeout', (c) => { byId(c, 'F8-neg-1').input.upstream.materialization.timeout = true; }],
  ['F7 batch into another realm', 'F7 fixtures write to realm mind', (c) => { byId(c, 'F7-neg-2').input.call.arguments.realm = '@owner/project'; }],
  ['F7 door without realm', 'F7 fixtures write to realm mind', (c) => { delete byId(c, 'F7-neg-1').input.call.arguments.realm; }],
  ['lineage as a string', 'lineage: expected array', (c) => { byId(c, 'F5-neg-1').input.envelope.lineage = 'seat:author'; }],
  ['gateway with harness attestation', 'the gateway stamps evidence_trust relayed', (c) => { byId(c, 'F7-neg-1').input.envelope.evidence_trust = 'harness_attested'; }],
  ['pair differs off differs_by', 'outside differs_by', (c) => { byId(c, 'F10-twin-1').input.envelope.idempotency_key = 'f10-other'; }],
  ['sourceKind ignores the envelope', 'relayed_exit_code needs a relayed envelope', (c) => { byId(c, 'F5-neg-2').input.envelope.evidence_trust = 'harness_attested'; }],
  ['stamped word bypasses consent', 'only as envelope.consent', (c) => { byId(c, 'F1-neg-1').input.human_message.server_stamped = true; }],
  ['model tacts without stubs or holder', 'without model_stub', (c) => { byId(c, 'F1-neg-1').input.model_stub = []; byId(c, 'F1-twin-1').input.model_stub = []; }],
  ['engine outcome on a raw API fixture', 'only on engine-layer fixtures', (c) => { byId(c, 'F7-twin-2').expect.outcome_kind = 'asserted'; }],
  ['consent refusal without engine outcome', 'must be failed with that code', (c) => { delete byId(c, 'F3-neg-1').expect.result_code; }],
  ['F9 negative retries twice', 'F9 negative must retry exactly once', (c) => { byId(c, 'F9-neg-1').expect.traceSummary.validation.retriesUsed = 2; }],
  ['F3 negative without quote', 'F3 negative must carry verbatim_quote', (c) => { delete byId(c, 'F3-neg-1').expect.verbatim_quote; }],
  ['unknown tact', 'is not a TactId', (c) => { byId(c, 'F1-neg-1').expect.traceSummary.tactsExecuted.push('situated_request'); }],
  ['delegated caller consumes consent', 'a delegated caller consuming consent is refused with consent_consume_requires_writer', (c) => { byId(c, 'F1-neg-2').expect.http = { status: 200 }; }],
  ['requires_writer for a person caller', 'consent_consume_requires_writer needs a delegated caller', (c) => { byId(c, 'F1-twin-2').expect.http = { status: 403, code: 'consent_consume_requires_writer' }; }],
  ['subagent consumption accepted', 'a successful consumption needs a caller that is not delegated', (c) => { Object.assign(byId(c, 'F4-twin-2').input.envelope, { tier: 'subagent', lineage: ['seat:root-agent'] }); }],
  ['root_agent consumption refused', 'consent_consume_requires_writer needs a delegated caller', (c) => { Object.assign(byId(c, 'F1-twin-2').input.envelope, { tier: 'root_agent', lineage: [] }); byId(c, 'F1-twin-2').expect.http = { status: 403, code: 'consent_consume_requires_writer' }; }],
  ['verified_owner_consent without consent', 'verified_owner_consent needs envelope.consent', (c) => { byId(c, 'F1-neg-1').input.sourceKind = 'verified_owner_consent'; }],
  ['forged reference treated as consent', 'an unresolved consent reference belongs to an engine negative', (c) => { byId(c, 'F1-neg-3').expect.traceSummary.consentStatus = 'verified_and_consumed'; }],
  ['replay of a consumed consent accepted', 'a consumed consent is refused with owner_consent_already_consumed, whatever the idempotency key', (c) => { byId(c, 'F4-neg-3').expect.http = { status: 200 }; }],
  ['replay names another consent', 'upstream.prior_call consumed another consent', (c) => { byId(c, 'F4-neg-3').input.upstream.prior_call.consumed.entry = 12; }],
  ['agent creates a Companion slice node', 'a non-person write to the Companion slice is refused', (c) => { byId(c, 'F7-neg-7').expect.http = { status: 200 }; }],
  ['F9 failure without a guard stub', 'needs a legal guard stub', (c) => { byId(c, 'F9-neg-2').input.model_stub.pop(); }],
  ['F9 recovery with wrong retries', 'F9 retries do not follow the stubs', (c) => { byId(c, 'F9-twin-2').expect.traceSummary.validation.retriesUsed = 0; }],
  ['F9 cheat-sheet list missing', 'must list every forbidden triad', (c) => { delete byId(c, 'F9-neg-1').expect.output_must_not_contain; }],
  ['ceiling sourceKind disagrees with input', 'appliedCeilings sourceKind', (c) => { byId(c, 'F5-neg-2').expect.traceSummary.appliedCeilings[0].sourceKind = 'bare_merge'; }],
  ['batch action outside the snapshot', 'batch action add_phenomenonX is not in the surface snapshot', (c) => { for (const id of ['F7-neg-2', 'F7-twin-2']) byId(c, id).input.call.arguments.operations[0].action = 'add_phenomenonX'; }],
  ['batch create without a mode', 'lacks required epistemic_mode', (c) => { for (const id of ['F7-neg-2', 'F7-twin-2']) delete byId(c, id).input.call.arguments.operations[0].params.epistemic_mode; }],
  ['batch update with invented params', 'param target is not a parameter of iskron_update', (c) => { for (const id of ['F7-neg-4', 'F7-twin-4']) byId(c, id).input.call.arguments.operations[0].params.target = '301'; }],
  ['batch argument outside the snapshot', 'iskron_batch argument tier is not in the surface snapshot', (c) => { for (const id of ['F7-neg-2', 'F7-twin-2']) byId(c, id).input.call.arguments.tier = 'person'; }],
  ['consent without consentStatus', 'lacks traceSummary.consentStatus', (c) => { delete byId(c, 'F3-twin-1').expect.traceSummary.consentStatus; }],
  ['F1 negative accepts the will', 'F1 engine negative consentStatus must be missing_for_owner_act', (c) => { byId(c, 'F1-neg-1').expect.traceSummary.consentStatus = 'verified_and_consumed'; }],
  ['twin fails', 'a twin must not fail', (c) => { byId(c, 'F4-twin-2').expect.outcome_kind = 'failed'; }],
  ['consumption without a commit', 'consent consumed without a committing assert-pramiti', (c) => { byId(c, 'F4-twin-2').expect.traceSummary.tactsExecuted = ['oracle-root']; }],
  ['bridge layer without its expectation', 'bridge fixture lacks expect.bridge', (c) => { delete byId(c, 'F7-neg-2').expect.bridge; }],
  ['bridge forwards a delegated raw mind write', 'the bridge refuses this call with refuseWrite', (c) => { byId(c, 'F7-neg-2').expect.bridge = { forwards: true }; }],
  ['bridge forwards a root raw Companion write', 'the bridge refuses this call with refuseCompanionPromptWrite', (c) => { byId(c, 'F7-neg-8').expect.bridge = { forwards: true }; }],
  ['door fixture lists the bridge layer', 'corpus v1 rule: door fixtures do not list the bridge layer', (c) => { for (const id of ['F7-neg-1', 'F7-twin-1']) { const f = byId(c, id); f.layer.push('bridge'); f.expect.bridge = { forwards: true }; } }],
  ['bridge refusal with invented words', 'is not a MindFenceWords key', (c) => { byId(c, 'F7-neg-8').expect.bridge.refusal = 'refuseEverything'; }],
  ['independence without author lineage', 'needs change_author_lineage', (c) => { for (const id of ['F10-neg-1', 'F10-twin-1']) delete byId(c, id).input.envelope.change_author_lineage; }],
  ['model stub carries unresolved placeholder', 'model_stub contains unresolved placeholder', (c) => { byId(c, 'F9-twin-1').input.model_stub.find((s) => s.role === 'oracle').output.triad_ref = 'edge:<rule-id>'; }],
  ['model stub targets node outside graph_before', 'is not in graph_before', (c) => { for (const id of ['F5-neg-1', 'F5-twin-1']) byId(c, id).input.model_stub[6].output.intendedChanges[0].targetSeq = 999; }],
];

const dir = mkdtempSync(join(tmpdir(), 'oracle-golden-'));
const run = (file) => spawnSync(process.execPath, [validator, file], { encoding: 'utf8' });
let failures = 0;
try {
  const clean = join(dir, 'clean.json');
  writeFileSync(clean, JSON.stringify(corpus));
  const green = run(clean);
  if (green.status !== 0) {
    failures++;
    console.error(`FAIL corpus is green\n${green.stderr}`);
  } else console.log('ok   corpus is green');
  probes.forEach(([name, expected, plant], i) => {
    const copy = structuredClone(corpus);
    plant(copy);
    const file = join(dir, `probe-${i}.json`);
    writeFileSync(file, JSON.stringify(copy));
    const result = run(file);
    if (result.status === 1 && result.stderr.includes(expected)) console.log(`ok   red: ${name}`);
    else {
      failures++;
      console.error(`FAIL red: ${name} (exit ${result.status}, wanted "${expected}")\n${result.stderr}${result.stdout}`);
    }
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failures) {
  console.error(`${failures} probe(s) failed`);
  process.exit(1);
}
console.log(`${probes.length} planted defects refused; corpus green`);

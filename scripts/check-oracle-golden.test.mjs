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
  ['model tacts without stubs or holder', 'without model_stub', (c) => { c.open_parameters = c.open_parameters.filter((p) => p.ref !== 'model_stub@v1.1'); }],
  ['engine outcome on a raw API fixture', 'only on engine-layer fixtures', (c) => { byId(c, 'F7-twin-2').expect.outcome_kind = 'asserted'; }],
  ['consent refusal without engine outcome', 'must be failed with that code', (c) => { delete byId(c, 'F3-neg-1').expect.result_code; }],
  ['F9 negative retries twice', 'F9 negative must retry exactly once', (c) => { byId(c, 'F9-neg-1').expect.traceSummary.validation.retriesUsed = 2; }],
  ['F3 negative without quote', 'F3 negative must carry verbatim_quote', (c) => { delete byId(c, 'F3-neg-1').expect.verbatim_quote; }],
  ['unknown tact', 'is not a TactId', (c) => { byId(c, 'F1-neg-1').expect.traceSummary.tactsExecuted.push('situated_request'); }],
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

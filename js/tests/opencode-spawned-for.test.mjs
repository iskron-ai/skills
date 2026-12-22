// The taken word of a raised root (graph @nks/nks-dev, #10043): it names only a graph the claim
// was made in — a claim without a realm string leaves no word naming «undefined».
import assert from "node:assert/strict";
import { test } from "node:test";

import { createSpawnStarts } from "../opencode/spawned-for.ts";

const pair = { invite: 7, room: "70efab85-1f3b-46a2-a279-c9e806a9b371" };
const receipt = {
  structuredContent: {
    action: "register",
    seats: [{ seat_id: "seat-1", standing: "@alari:proba", spawned_for: pair }],
  },
};

async function claimed(args) {
  const starts = createSpawnStarts(async () => []);
  await starts.prompt("s", `iskron/spawned_for: ${JSON.stringify(pair)}\nhello`, "m1");
  starts.verify("s", { action: "register", name: "proba", spawned_for: pair, ...args }, receipt);
  return starts;
}

test("a claim without a realm string: no taken word, never «undefined»", async () => {
  for (const realm of [undefined, 5, ""]) {
    const word = (await claimed(realm === undefined ? {} : { realm })).taken("s");
    assert.equal(word, null, `realm ${JSON.stringify(realm)}: ${word}`);
  }
});

// №4050 [55]: a failed re-registration after the confirmed claim refuses that call only.
test("after the confirmed claim a failed register again does not shut the session", async () => {
  const starts = await claimed({ realm: "@nks/nks-dev" });
  assert.throws(() =>
    starts.verify("s", { action: "register", name: "other", spawned_for: pair }, { isError: true }),
  );
  assert.doesNotThrow(() => starts.guard("s"));
  assert.doesNotThrow(() => starts.apply("s", "iskron_case", { action: "join" }));
});

// The same pair asked again by the session that holds it: answered without the wire.
test("a stand again with the held pair is answered by the session's own seat", async () => {
  const starts = await claimed({ realm: "@nks/nks-dev", karta: "931" });
  const args = { realm: "@nks/nks-dev", karta: "931", spawned_for: pair };
  const word = starts.apply("s", "iskron_stand", args);
  assert.ok(typeof word === "string" && word.includes("@alari:proba"), String(word));
  assert.ok(word.includes(pair.room), word);
  const inherited = starts.apply("s", "iskron_stand", { realm: "@nks/nks-dev", karta: "931" });
  assert.equal(inherited, word);
  const other = { invite: 8, room: pair.room };
  assert.throws(() =>
    starts.apply("s", "iskron_stand", { realm: "@nks/nks-dev", karta: "931", spawned_for: other }),
  );
});

// Only a repeated registration of the held pair is answered locally: a stand that sets status,
// knocks into a room, takes or mutes siblings goes to the bridge (#9959).
test("a stand carrying an act beyond registration reaches the bridge", async () => {
  const acts = [
    { status: "busy" },
    { room: pair.room },
    { room_karta: "1226" },
    { take: true },
    { mute_siblings: true },
    { repeat_knock: true },
  ];
  for (const act of acts) {
    const starts = await claimed({ realm: "@nks/nks-dev", karta: "931" });
    const args = { realm: "@nks/nks-dev", karta: "931", ...act };
    assert.equal(starts.apply("s", "iskron_stand", args), undefined, JSON.stringify(act));
    assert.ok(!Object.hasOwn(args, "spawned_for"), `${JSON.stringify(act)}: pair re-attached`);
  }
});

test("a claim with its realm names that graph", async () => {
  const word = (await claimed({ realm: "@nks/nks-dev" })).taken("s");
  assert.ok(word?.includes("@nks/nks-dev") && word.includes(pair.room), word ?? "(none)");
});

// #9959 v16, #9969 v12: the orchestrator submits the pair and the brief on one line — a
// multi-line --prompt the terminal turns into a paste that is never sent. The plugin of the
// same delivery admits the one-line form exactly as the two-line one.
test("the one-line form seats the pair and hands the session the same-line remainder", async () => {
  const starts = createSpawnStarts(async () => []);
  const one = await starts.prompt(
    "s1",
    `iskron/spawned_for: ${JSON.stringify(pair)} brief after the pair`,
    "m1",
  );
  assert.equal(one, "brief after the pair");
  // Another pair: a second session with the same one waits its admission pause (#10782).
  const two = await starts.prompt(
    "s2",
    `iskron/spawned_for: ${JSON.stringify({ ...pair, invite: 8 })}\nbrief line`,
    "m2",
  );
  assert.equal(two, "brief line");
  for (const s of ["s1", "s2"]) assert.ok(starts.has(s), s);
});

// #10598: a role raised in its home by the description names itself on the line — the root
// seats it, not its cover's role; the register still takes the bare pair.
test("the line's role is the session's, and the pair stays bare", async () => {
  const starts = createSpawnStarts(async () => []);
  const line = `iskron/spawned_for: ${JSON.stringify({ ...pair, karta: 3478 })} brief`;
  assert.equal(await starts.prompt("s", line, "m1"), "brief");
  assert.equal(starts.karta("s"), "3478");
  const args = { realm: "@nks/nks-dev", karta: "3478" };
  starts.apply("s", "iskron_stand", args);
  assert.deepEqual(args.spawned_for, pair);
  const plain = createSpawnStarts(async () => []);
  await plain.prompt("s", `iskron/spawned_for: ${JSON.stringify(pair)} brief`, "m1");
  assert.equal(plain.karta("s"), undefined);
});

for (const [why, karta] of [
  ["zero", 0],
  ["a string", "3478"],
  ["a fraction", 1.5],
])
  test(`the line's role must be a role number: ${why}`, async () => {
    const starts = createSpawnStarts(async () => []);
    const line = `iskron/spawned_for: ${JSON.stringify({ ...pair, karta })} brief`;
    await assert.rejects(starts.prompt("s", line, "m"), /spawned_for/);
    assert.ok(!starts.has("s"));
  });

// #9959: the line carries this delivery's mark; another delivery's plugin in the same harness
// (its own mark, or the bare line of an older one) leaves it be — and so does this one.
test("a pair line without this delivery's mark is ordinary text: no seat, no refusal", async () => {
  const starts = createSpawnStarts(async () => []);
  for (const [i, text] of [
    `spawned_for: ${JSON.stringify(pair)} brief`,
    `spawned_for: ${JSON.stringify(pair)}\nbrief`,
    `verstak/spawned_for: ${JSON.stringify(pair)} brief`,
  ].entries()) {
    assert.equal(await starts.prompt(`s${i}`, text, `m${i}`), text);
    assert.equal(starts.taken(`s${i}`), null);
  }
});

for (const [why, text] of [
  ["no space after the object", `iskron/spawned_for: ${JSON.stringify(pair)}x`],
  ["space and no remainder", `iskron/spawned_for: ${JSON.stringify(pair)} `],
])
  test(`the one-line form refuses a broken remainder: ${why}`, async () => {
    const starts = createSpawnStarts(async () => []);
    await assert.rejects(starts.prompt("s", text, "m"), /spawned_for/);
    assert.ok(!starts.has("s"));
  });

// #13197: OpenAI strict-schema envelope emits empty placeholders (`spawned_for: {invite: 0, room: ""}`,
// `status: ""`, `take: false`, `repeat_knock: false`, `mute_siblings: false`) on every stand call.
test("OpenAI strict-schema stand envelope claims once, answers held on repeat, and forwards busy status", async () => {
  const strictEnvelope = () => ({
    realm: "@nks/nks-dev",
    karta: "#931",
    name: "",
    model: "gpt-5.4",
    cwd: "",
    room: "",
    room_karta: "",
    repeat_knock: false,
    take: false,
    mute_siblings: false,
    status: "",
    satellite_of: "",
    context_restored: false,
    spawned_for: { invite: 0, room: "" },
  });

  // Unspawned root session: placeholder and null are stripped cleanly without throwing.
  const plain = createSpawnStarts(async () => []);
  const plainArgs = strictEnvelope();
  assert.equal(plain.apply("root", "iskron_stand", plainArgs), undefined);
  assert.equal(Object.hasOwn(plainArgs, "spawned_for"), false);
  assert.doesNotThrow(() =>
    plain.verify("root", { spawned_for: { invite: 0, room: "" } }, { isError: true }),
  );
  assert.doesNotThrow(() => plain.verify("root", { spawned_for: null }, { isError: true }));

  // Spawned session: primary apply replaces placeholder with launch pair, verify confirms receipt.
  const starts = createSpawnStarts(async () => []);
  await starts.prompt("s", `iskron/spawned_for: ${JSON.stringify(pair)}\nhello`, "m1");
  const firstArgs = { ...strictEnvelope(), name: "proba" };
  assert.equal(starts.apply("s", "iskron_stand", firstArgs), undefined);
  assert.deepEqual(firstArgs.spawned_for, pair);
  starts.verify("s", firstArgs, receipt);
  assert.ok(starts.taken("s")?.includes(pair.room));

  // Repeated apply with strict envelope (with model="gpt-5.4" or model="", or spawned_for=null) answers held locally.
  for (const extra of [{ model: "gpt-5.4" }, { model: "" }, { spawned_for: null }]) {
    const againArgs = { ...strictEnvelope(), ...extra };
    const heldWord = starts.apply("s", "iskron_stand", againArgs);
    assert.ok(
      typeof heldWord === "string" &&
        heldWord.includes("@alari:proba") &&
        heldWord.includes(pair.room),
      `expected held word for ${JSON.stringify(extra)}, got ${String(heldWord)}`,
    );
    assert.equal(Object.hasOwn(againArgs, "spawned_for"), false);
  }

  // Real busy status update inside strict envelope passes through to the bridge without re-attaching spawned_for.
  const busyArgs = { ...strictEnvelope(), model: "", status: "работаю" };
  assert.equal(starts.apply("s", "iskron_stand", busyArgs), undefined);
  assert.equal(Object.hasOwn(busyArgs, "spawned_for"), false);

  // #13942: the same pair named explicitly with a busy line and a model goes without it — no
  // second register, no receipt asked of the busy line's answer.
  const samePair = { realm: "nks-dev", status: "работаю", model: "m", spawned_for: { ...pair } };
  assert.equal(starts.apply("s", "iskron_stand", samePair), undefined);
  assert.equal(Object.hasOwn(samePair, "spawned_for"), false);
  assert.doesNotThrow(() => starts.verify("s", samePair, { content: [] }));
});

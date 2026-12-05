import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveInvite } from "../bridge/orchestra-resolve.ts";

const row = {
  realm: "@nks/nks-dev",
  karta: 931,
  repository: "github.com/probe/one",
  author: "@tester",
};
const offer = (launcher, seq, home, adapter = "orca") => ({
  launcher,
  seq,
  host: null,
  adapter,
  limit: 3,
  callers: [],
  clone: null,
  harnesses: adapter === "orca" ? { opencode: { models: ["m"] } } : { dsh: { models: ["m"] } },
  homes: home ? { "@nks/nks-dev#931": "/checkout" } : undefined,
  checkouts: {},
});
const choices = (...ls) => ({
  account: "tester",
  own: new Map(ls.map((l) => [l.launcher, l])),
  elsewhere: new Map(),
  refused: [],
});

test("implicit launcher: home first, then newest; explicit wins", () => {
  const orca = offer("orca", 71, true);
  const dsh = offer("dsh", 76, false, "bridge");
  assert.equal(resolveInvite(row, choices(orca, dsh), {}).own?.launcher, "orca");
  dsh.homes = { "@nks/nks-dev#931": "/checkout" };
  assert.equal(resolveInvite(row, choices(orca, dsh), {}).own?.launcher, "dsh");
  assert.equal(
    resolveInvite({ ...row, launcher: "orca" }, choices(orca, dsh), {}).own?.launcher,
    "orca",
  );
  assert.equal(resolveInvite(row, choices({ ...orca, homes: {} }, dsh), {}).own?.launcher, "dsh");
  assert.equal(
    resolveInvite(row, choices({ ...orca, homes: {} }, { ...dsh, homes: {} }), {}).code,
    "launcher_missing",
  );
  assert.equal(
    resolveInvite(row, choices(offer("orca", 71, false), offer("dsh", 76, false, "bridge")), {}).own
      ?.launcher,
    "dsh",
  );
});

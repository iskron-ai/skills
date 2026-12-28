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
  assert.equal(
    resolveInvite({ ...row, repository: null }, choices(orca, dsh), {}).own?.launcher,
    "orca",
  );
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

// The launch's own reach (checkoutFor, Orca's checkouts) decides the fit, not the checkouts map alone.
const orcaKnows = (l, repo) => l.adapter === "orca" && repo === row.repository;
const unrelated = { "@nks/nks-dev#999": "/elsewhere" };

test("implicit launcher: an unrelated role's home does not block the launch the description can make", () => {
  const orca = { ...offer("orca", 71, false), homes: unrelated };
  assert.equal(resolveInvite(row, choices(orca), {}, orcaKnows).own?.launcher, "orca");
});

test("implicit launcher: Orca with the role's home beats dsh without it", () => {
  const orca = offer("orca", 71, true);
  const dsh = offer("dsh", 76, false, "bridge");
  assert.equal(resolveInvite(row, choices(orca, dsh), {}, orcaKnows).own?.launcher, "orca");
  assert.equal(resolveInvite(row, choices(orca, dsh), {}, () => false).own?.launcher, "orca");
});

test("implicit launcher: neither a home nor a reach — launcher_missing as before", () => {
  const orca = { ...offer("orca", 71, false), homes: unrelated };
  const dsh = offer("dsh", 76, false, "bridge");
  assert.equal(resolveInvite(row, choices(orca, dsh), {}, () => false).code, "launcher_missing");
});

// 16-m3 on 8.24.0 (#12863): dsh rows hung in stopping after exit 0 ate the limit.
test("limit 1: a stopping row whose process has ended holds no slot; a live one does (#12863)", () => {
  const dsh = { ...offer("dsh", 76, true, "bridge"), limit: 1 };
  const stuck = { launcher: "dsh", state: "stopping", at: "t" };
  const gone = { ...stuck, process_end: { kind: "exited", code: 0, at: "t" } };
  assert.equal(resolveInvite(row, choices(dsh), { k: gone }).own?.launcher, "dsh");
  const closed = { ...stuck, closed: "client_exited" };
  assert.equal(resolveInvite(row, choices(dsh), { k: closed }).own?.launcher, "dsh");
  assert.equal(resolveInvite(row, choices(dsh), { k: stuck }).code, "limit_reached");
});

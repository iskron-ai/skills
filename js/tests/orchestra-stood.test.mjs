// The checkout of adapter bridge when the description names none — as the one written by default
// (graph @nks/nks-dev, #14646): the folder of this machine an agent of the call's own graph stood
// in, by its origin. One — raised there; none, two or another graph's — refused as before.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { cli, REALM, REPO } from "./dsh-kit.mjs";
import { headlessInvite, leadingHeadless } from "./headless-kit.mjs";

const git = (cwd, ...args) => execFileSync("git", args, { cwd, stdio: "ignore" });

const CARD = { host: hostname(), adapter: "bridge", limit: 1 };

async function setup(t, options = {}) {
  const o = await leadingHeadless(t, "claude", { mapped: false, seat: false, ...options });
  git(o.checkout, "remote", "add", "origin", `https://${REPO}.git`);
  let n = 0;
  return {
    ...o,
    stood: (cwd, realm = REALM) =>
      writeFileSync(
        join(o.dir, "standings", `stood-${++n}.hold`),
        JSON.stringify({ realm, karta: 931, name: `s${n}`, cwd, at: 1 }),
      ),
    clone: (name) => {
      const path = join(o.dir, name);
      git(o.dir, "clone", o.checkout, path);
      git(path, "remote", "set-url", "origin", `git@${REPO.replace("/", ":")}.git`);
      return path;
    },
    async called(attrs, args = []) {
      await o.queue([headlessInvite("claude", 1, attrs)]);
      return (await cli(o.dir, ["step", ...args])).out;
    },
  };
}

test("one folder agents stood in: raised there, a linked worktree stands for its checkout", async (t) => {
  const o = await setup(t);
  const linked = join(o.dir, "linked");
  git(o.checkout, "worktree", "add", "--detach", linked);
  o.stood(linked);
  o.stood(o.checkout);
  assert.match(await o.called(), /invite 1: launched/);
  assert.ok(o.run(1).worktree.startsWith(o.checkout));
});

test("none: no folder, another graph's, another repository's", async (t) => {
  const o = await setup(t);
  o.stood(o.checkout, "@x/other");
  const other = join(o.dir, "other");
  mkdirSync(other);
  git(other, "init");
  git(other, "remote", "add", "origin", "https://github.com/probe/two.git");
  o.stood(other);
  o.stood(join(o.dir, "gone"));
  assert.match(await o.called(), /invite 1: no_checkout/);
  assert.equal(o.calls().length, 0);
});

test("two checkouts of the repository: refused, neither is guessed", async (t) => {
  const o = await setup(t);
  o.stood(o.checkout);
  o.stood(o.clone("second"));
  assert.match(await o.called(), /invite 1: ambiguous_checkout/);
  assert.equal(o.calls().length, 0);
});

test("the person's checkouts are older than the search", async (t) => {
  const o = await setup(t, { mapped: true });
  o.stood(o.clone("second"));
  assert.match(await o.called(), /invite 1: launched/);
  assert.ok(o.run(1).worktree.startsWith(o.checkout));
});

test("a card with another role's home beside it does not hide the folder found", async (t) => {
  const homes = (o) => ({ [`${REALM}#5`]: o });
  const o = await setup(t, {
    beside: [
      () => ({
        ...CARD,
        launcher: "other-role",
        harnesses: { codex: { models: ["m"] } },
        homes: homes("/nowhere"),
      }),
    ],
  });
  // The kit maps the card beside; the person's names a home alone.
  const beside = o.fake.state.mind.orchestra[1];
  const { checkouts: _, ...body } = JSON.parse(beside.body);
  beside.body = JSON.stringify(body);
  o.stood(o.checkout);
  const bare = { launcher: undefined, harness: undefined, model: undefined };
  assert.match(await o.called(bare, ["--dry-run"]), /invite 1: would launch/);
  assert.match(await o.called(bare), /invite 1: launched/);
});

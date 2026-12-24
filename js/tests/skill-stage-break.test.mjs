// A laying broken at any step loses nothing of the person's (#14570, @nks/nks-dev). The disk is
// photographed before every write that follows the move of a skill: each picture is the state a
// death at that step leaves. The harness copies are the Windows branch on a stand-in platform.
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";

import { cli, homeEnv, newHome, release, releaseSource, snapshot } from "./skill-release.mjs";

const real = { ...fs };
const MINE = "the person's own words\n";
const [A, B] = [release("5.1.0", { gone: { "SKILL.md": "gone\n" } }), release("5.2.0")];
const source = await releaseSource([A, B]);
const home = newHome();
const photos = real.mkdtempSync(join(tmpdir(), "skill-photos-"));
Object.assign(process.env, source.env, homeEnv(home));
delete process.env.XDG_STATE_HOME;
after(async () => {
  await source.stop();
  for (const d of [home, photos]) real.rmSync(d, { recursive: true, force: true });
});
const { laySkills, removeSkills } = await import("../bridge/skilllay.ts");

const shared = join(home, ".agents", "skills");
const cursor = join(home, ".cursor", "skills");
const lay = (version) => laySkills({ version, platform: "win32" });
const WRITES = ["renameSync", "rmSync", "rmdirSync", "unlinkSync", "mkdirSync", "writeFileSync"];

let taken = 0;
function photo(tear) {
  const to = join(photos, String(++taken));
  real.cpSync(home, to, { recursive: true, verbatimSymlinks: true });
  // Its writer is dead: nobody holds the home.
  real.rmSync(join(to, ".iskron-bridge", "delivery.lock"), { force: true });
  if (tear) real.rmSync(join(to, tear.slice(home.length + 1)), { force: true });
  return to;
}
function develop(picture) {
  real.rmSync(home, { recursive: true, force: true });
  real.cpSync(picture, home, { recursive: true, verbatimSymlinks: true });
}

/** Pictures before every write of `act` from the moment `watch` is moved (null — from the start). */
async function pictures(act, watch, mine) {
  const out = [];
  let armed = !watch;
  for (const op of WRITES)
    fs[op] = (...a) => {
      if (!armed && op === "renameSync" && a[0] === watch) {
        armed = true;
        // The edit of the last moment: after every look at the directory, before its move.
        if (mine) real.writeFileSync(join(watch, "SKILL.md"), MINE);
      }
      if (armed) {
        out.push(photo());
        const text = op === "rmSync" && join(String(a[0]), "SKILL.md");
        if (text && real.existsSync(text)) out.push(photo(text)); // died halfway through a removal
      }
      return real[op](...a);
    };
  syncBuiltinESMExports();
  try {
    await act();
  } finally {
    for (const op of WRITES) fs[op] = real[op];
    syncBuiltinESMExports();
  }
  assert.ok(armed, "the skill was moved");
  return out;
}
const fresh = async () => {
  for (const n of real.readdirSync(home)) real.rmSync(join(home, n), { recursive: true });
  real.mkdirSync(join(home, ".cursor"), { recursive: true });
  await lay("5.1.0");
};
const text = (dir) => real.readFileSync(join(dir, "SKILL.md"), "utf8");
const stages = () =>
  real.readdirSync(join(home, ".agents")).filter((n) => n.startsWith(".skill-stage"));
const held = (words) =>
  Object.entries(snapshot(home))
    .filter(([, t]) => t === words)
    .map(([p]) => p);

const update = () => lay("5.2.0");
/** The next run after a break. After a finished removal the person's skill holds its name by
 * the home record, as a kept file does: the next laying goes around it — and in the shared root
 * names it — and nothing of the set is refused for that name. */
const recover = async (kept) => {
  const { edited } = await update();
  if (kept) assert.ok(edited.includes(kept), `the person's edit is not named: ${edited}`);
};
const cases = [
  ["the shared root, an update", join(shared, "entry"), update],
  ["the shared root, a retired skill", join(shared, "gone"), update],
  ["the shared root, a removal", join(shared, "entry"), removeSkills],
  ["a harness copy, an update", join(cursor, "entry"), update],
  ["a harness copy, a retired skill", join(cursor, "gone"), update],
  ["a harness copy, a removal", join(cursor, "entry"), removeSkills],
];

for (const [name, dir, act] of cases) {
  test(`break: an edit of the last moment comes back, whatever the step — ${name}`, async () => {
    await fresh();
    const next = () => recover(dir.startsWith(shared) ? basename(dir) : null);
    const broken = await pictures(act, dir, true);
    assert.equal(text(dir), MINE, "without a break it stays too");
    assert.ok(broken.length >= 3, `only ${broken.length} steps`);
    for (const [i, picture] of broken.entries()) {
      develop(picture);
      // While the edit lies parked, the recovery itself dies at its every step too.
      const parked = !real.existsSync(dir);
      const again = parked ? await pictures(next, null) : void (await next());
      for (const [j, second] of [null, ...(again ?? [])].entries()) {
        if (second) {
          develop(second);
          await next();
        }
        const at = `step ${i}, recovery ${j}`;
        assert.ok(real.existsSync(join(dir, "SKILL.md")), `${at}: the edit is lost`);
        assert.equal(text(dir), MINE, at);
        assert.deepEqual(stages(), [], at);
      }
    }
  });

  test(`break: ours is finished whole, never taken for an edit — ${name}`, async () => {
    await fresh();
    for (const [i, picture] of (await pictures(act, dir)).entries()) {
      develop(picture);
      const { edited } = await update();
      assert.deepEqual(edited, [], `step ${i}`);
      assert.deepEqual(snapshot(shared), snapshot(cursor), `step ${i}`);
      assert.deepEqual(Object.keys(snapshot(shared)).length, 5, `step ${i}`);
      assert.equal(text(join(shared, "entry")), "entry 5.2.0\n", `step ${i}`);
    }
  });

  test(`break: the place taken meanwhile — the edit is kept and named — ${name}`, async () => {
    await fresh();
    let met = 0;
    for (const [i, picture] of (await pictures(act, dir, true)).entries()) {
      develop(picture);
      if (real.existsSync(dir)) continue;
      met++;
      real.mkdirSync(dir, { recursive: true });
      real.writeFileSync(join(dir, "SKILL.md"), "somebody's new one\n");
      for (const turn of [1, 2]) {
        const { stranded } = await update();
        const [kept, ...more] = held(MINE);
        assert.ok(kept, `step ${i}, run ${turn}: the edit is lost`);
        assert.deepEqual(more, []);
        assert.equal(text(dir), "somebody's new one\n");
        assert.equal(stranded.length, 1, `step ${i}, run ${turn}: named`);
        assert.equal(join(stranded[0].path, "SKILL.md"), join(home, kept));
        assert.equal(stranded[0].from, dir);
      }
    }
    assert.ok(met > 0, "no step leaves the place empty");
  });
}

test("break: an edit that cannot return stops nothing and is told everywhere", async () => {
  await fresh();
  const dir = join(cursor, "entry");
  const states = await pictures(update, dir, true);
  develop(states.find((p) => !real.existsSync(join(p, ".cursor", "skills", "entry"))));
  // The harness's directory is a file now: nothing can be put back into it.
  real.rmSync(join(home, ".cursor"), { recursive: true });
  real.writeFileSync(join(home, ".cursor"), "a file\n");
  const install = await cli(home, source, ["skills", "install"]);
  assert.equal(install.code, 0, install.out + install.err);
  const [kept] = held(MINE);
  assert.ok(kept, "the edit is lost");
  const path = join(home, kept, "..");
  assert.ok(install.out.includes(path), install.out);
  assert.ok(install.out.includes(dir), install.out);
  const doctor = await cli(home, source, ["doctor", "http://127.0.0.1:9/mcp"]);
  assert.ok(doctor.out.includes(path), "doctor names it");
  const gone = await cli(home, source, ["uninstall", "--purge"], { ISKRON_BRIDGE_AUTH_DIR: "" });
  assert.ok(gone.out.includes(path), gone.out);
  assert.equal(text(path), MINE, "uninstall leaves it");
  // The person puts it back by hand: what is left of ours goes by itself.
  real.rmSync(join(home, ".cursor"));
  real.cpSync(path, dir, { recursive: true });
  const { stranded } = await update();
  assert.deepEqual([stranded, stages(), text(dir)], [[], [], MINE]);
});

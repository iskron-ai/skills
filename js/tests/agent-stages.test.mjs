// Records for agents by stage (graph @nks/nks-dev, nodes #14574, #14597): the pair slice/stage read
// off a node's card, the former marks read as that pair, the pick for a stage, the session's memory
// of what was given, and the stage told by a tool call.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createGiven } from "../shared/agentgiven.ts";
import { pickFor, recordOf } from "../shared/agentrecords.ts";
import { stagesOfCall } from "../shared/stagejudge.ts";

const card = ({ seq = 11, type = "phenomenon", v = 1, body = "Тело", attrs = {} } = {}) =>
  [
    `📏 Правило (#${seq}, ${type}, v${v})`,
    "  Модусы: anumita · vartamana · adhimoksha",
    "  ОПИСАНИЕ:",
    "⟦",
    body,
    "⟧",
    "",
    "  АТРИБУТЫ:",
    ...Object.entries(attrs).map(([k, x]) => `  ${k}: ${x}`),
  ].join("\n");
const rec = (o, source = "holon") => recordOf(card(o), "@acme/a", source);

test("a card gives the record whole: name, number, version, the body uncut", () => {
  const body = `Первая строка\n\n  slice: reality\n${"длинное ".repeat(400)}конец`;
  assert.deepEqual(rec({ seq: 7, v: 3, body, attrs: { slice: "agents", stage: "push" } }), {
    realm: "@acme/a",
    seq: "7",
    version: 3,
    type: "phenomenon",
    name: "📏 Правило",
    body,
    stage: "push",
  });
});

test("the former marks read as the pair until the nodes are marked anew", () => {
  assert.equal(rec({ type: "kriya", attrs: { slice: "reality" } }).stage, "verify");
  assert.equal(rec({ attrs: {} }, "standards").stage, null);
  assert.equal(rec({ attrs: { stage: "edit" } }, "standards").stage, "edit");
  assert.equal(rec({ attrs: { slice: "agents" } }).stage, null);
  assert.equal(rec({ type: "kriya", attrs: { slice: "ways" } }, "mind").stage, null);
});

test("what is not for agents is no record; an unknown stage word loses nothing", () => {
  assert.equal(rec({ attrs: { slice: "orchestra" } }, "mind"), null);
  assert.equal(rec({ attrs: { slice: "orchestra" } }, "standards"), null);
  assert.equal(rec({ attrs: { slice: "agents", stage: "deploy" } }).stage, null);
});

test("a card cut short is unread, not a node without a rule", () => {
  const whole = card({ attrs: { slice: "agents" } });
  const cut = (upTo) => recordOf(whole.slice(0, whole.indexOf(upTo)), "@acme/a", "holon");
  for (const upTo of ["⟦", "⟧", "  АТРИБУТЫ:"]) assert.equal(cut(upTo), undefined, upTo);
  assert.equal(recordOf("Ошибка: узел не найден", "@acme/a", "holon"), undefined);
  const bare = "📏 Без тела (#7, phenomenon, v1)\n  АТРИБУТЫ:\n  slice: agents";
  assert.equal(recordOf(bare, "@acme/a", "holon").body, "", "its name alone is the rule");
});

test("start takes the unstaged and what this harness cannot tell; verify never enters a turn", () => {
  const all = ["start", "push", "subagent", "verify", undefined].map((stage, i) =>
    rec({ seq: i + 1, attrs: { slice: "agents", ...(stage ? { stage } : {}) } }),
  );
  const seqs = (stage, can) => pickFor(all, stage, new Set(can)).map((r) => r.seq);
  assert.deepEqual(seqs("start", ["start", "push", "subagent"]), ["1", "5"]);
  assert.deepEqual(seqs("start", ["start", "push"]), ["1", "3", "5"]);
  assert.deepEqual(seqs("push", ["start", "push"]), ["2"]);
  assert.deepEqual(seqs("verify", ["start", "push", "verify"]), []);
});

test("given once per number and version; a newer version again; a compaction starts anew", () => {
  const given = createGiven();
  const one = rec({ seq: 5, v: 1, attrs: { slice: "agents" } });
  assert.deepEqual(given.fresh([one]), [one]);
  assert.deepEqual(given.fresh([one]), [one], "reading is not giving");
  given.note([one]);
  assert.deepEqual(given.fresh([one]), []);
  assert.deepEqual(given.fresh([{ ...one, realm: "@acme/b" }]).length, 1, "a number is per graph");
  assert.equal(given.fresh([{ ...one, version: 2 }]).length, 1);
  given.forget();
  assert.deepEqual(given.fresh([one]), [one]);
});

const sh = (command) => stagesOfCall("Bash", { command }, null);
test("a shell command names its stages before it runs", () => {
  assert.deepEqual(sh("git checkout -b fix/x origin/main"), ["branch"]);
  assert.deepEqual(sh("git switch -c fix/x"), ["branch"]);
  assert.deepEqual(sh("git -C /r worktree add .worktrees/x -b x"), ["branch"]);
  assert.deepEqual(sh("git branch fix/x"), ["branch"]);
  assert.deepEqual(sh("git push -u origin fix/x"), ["push"]);
  assert.deepEqual(sh("gh pr create --fill"), ["push"]);
  assert.deepEqual(sh("git push origin main"), ["merge"]);
  assert.deepEqual(sh("git push origin refs/tags/v1.0.0"), ["merge"]);
  assert.deepEqual(sh("gh pr merge 12 --squash"), ["merge"]);
  assert.deepEqual(sh("gh release create v1.0.0"), ["merge"]);
  assert.deepEqual(sh("git switch -c x && git commit -m y && git push"), ["branch", "push"]);
});

test("a look-alike names none", () => {
  for (const c of [
    "git branch",
    "git branch -a",
    "git branch -D old",
    "git branch --show-current",
    "git checkout main",
    "git worktree list",
    "git push --help",
    "git push --dry-run",
    "git push origin --delete old",
    "gh pr merge --help",
    "gh pr merge 3 --disable-auto",
    "gh pr view 3",
    'echo "git push"',
    'git commit -m "gh pr merge later"',
  ])
    assert.deepEqual(sh(c), [], c);
});

test("tools of every harness: a write, a subagent, a word to a human", () => {
  const of = (tool, input = {}) => stagesOfCall(tool, input, null);
  for (const t of ["Edit", "Write", "apply_patch", "write_to_file", "edit"])
    assert.deepEqual(of(t), ["edit"], t);
  for (const t of ["Agent", "Task", "subagent"]) assert.deepEqual(of(t), ["subagent"], t);
  assert.deepEqual(of("iskron_case", { action: "ask" }), ["human"]);
  assert.deepEqual(of("iskron_case", { action: "say" }), []);
  assert.deepEqual(of("iskron_channel", { action: "send", standing: "@ann" }), ["human"]);
  assert.deepEqual(of("iskron_channel", { action: "send", standing: "@ann:repo.agent" }), []);
  assert.deepEqual(of("Read"), []);
});

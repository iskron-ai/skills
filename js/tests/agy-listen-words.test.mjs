import assert from "node:assert/strict";
import { test } from "node:test";

import { setup, stand, textOf } from "./ownseat-kit.mjs";

test("agy listener instructions explain synchronous exits and multiple frames", async (t) => {
  const env = await setup(t);
  const bridge = await env.up(undefined, undefined, undefined, {
    name: "antigravity-client",
    version: "1",
  });
  const reply = await stand(bridge, { realm: "nks-dev", karta: 931, name: "proba" });
  const text = textOf(reply);
  assert.ok(!reply.result?.isError, text);
  assert.match(text, /сразу после каждого выхода/);
  assert.match(text, /пока команда действительно не уйдёт в фон/);
  assert.match(text, /несколько кадров — прочти их все/);
});

// What standings.log says of a seat's return after an update (stand-run-upgrade.mjs; graph
// @nks/nks-dev, nodes #6702, #15447). Two ways bring a seat back: by its hold record's binding —
// "resumed-from-disk <key>", a seat beside "resumed-from-disk beside <key>" — and, where the record
// is of a build before public addresses and names no binding, by a new connect — "resumed <key> by
// an earlier build's record" (js/bridge/earlierbuild.ts); its seat beside follows as above.
const quoted = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a line after `since` says that the seat `name` itself came back. */
export function cameBack(lines, name, since) {
  const key = `${quoted(name)}--\\S+`; // a hold key: <name>--<role>--<graph>
  const said = new RegExp(` (?:resumed-from-disk (?:beside )?${key}|resumed ${key} by an earlier build's record)(?::|$)`);
  return lines.some((l) => said.test(l) && Date.parse(l.slice(0, 24)) > since);
}

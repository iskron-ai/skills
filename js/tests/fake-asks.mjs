// The fake server's questions of a case, as the API keeps them (graph @nks/nks-dev, #6867, #6876):
// an ask pushed on a key is that key's open question, and a new ask on the same key closes the
// older one; an answer names its ask by in_reply_to (required) and is refused ask_not_open when
// that ask is not the open one. Cases the fake saw no ask of are not judged.
const num = (v) => /\d+/.exec(String(v ?? ""))?.[0] ?? "";

/** A server frame going out: an ask (not a repeat of one) opens its key. */
export function noteAsk(st, frame) {
  if (frame?.event_kind !== "room.ask" || frame.repeat === true) return;
  const room = num(frame.room?.seq);
  const key = frame.line?.key;
  if (room && key) st.openAsks.set(`${room}|${key}`, num(frame.entry_id ?? frame.line?.entry_id));
}

/** The refusal text of an answer the API would not take, or null. */
export function answerRefusal(st, args) {
  if (args?.action !== "answer") return null;
  if (!args.in_reply_to) return "answer: in_reply_to is required — the [N] of the ask";
  const room = num(args.room);
  const asks = [...st.openAsks].filter(([k]) => k.startsWith(`${room}|`));
  if (!asks.length) return null;
  const n = num(args.in_reply_to);
  const open = asks.find(([, entry]) => entry === n);
  if (!open) return `ask_not_open: [${n}] is not the open ask on its key — reread the key`;
  st.openAsks.delete(open[0]);
  return null;
}

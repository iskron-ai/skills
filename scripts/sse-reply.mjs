// The scripted provider's reply, without any test kit: the question run with explicit release
// paths needs no dev build of this working copy.

/** SSE of one reply: a tool call or plain text. */
export function sse(reply) {
  const chunk = (delta, finish_reason = null) => ({
    id: "chatcmpl-probe", object: "chat.completion.chunk", created: 1, model: "probe",
    choices: [{ index: 0, delta, finish_reason }],
  });
  const parts = reply.tool
    ? [chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_realign_1", type: "function", function: { name: reply.tool.name, arguments: JSON.stringify(reply.tool.args) } }] }), chunk({}, "tool_calls")]
    : [chunk({ role: "assistant", content: "OK" }), chunk({}, "stop")];
  return parts.map((p) => `data: ${JSON.stringify(p)}\n\n`).join("") + "data: [DONE]\n\n";
}

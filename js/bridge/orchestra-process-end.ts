// Classify an observed process end (graph @nks/nks-dev, node #12822).
import type { Run } from "./orchestra-run-types.ts";

export function processEnd(r: Run, at: string): NonNullable<Run["process_end"]> {
  const d = r.dsh;
  const session = d ? d.session : r.exec?.session;
  const exit = d?.exit;
  const code = exit && /^\d+$/.test(exit) ? Number(exit) : undefined;
  const signal = exit && /^SIG[A-Z0-9]+$/.test(exit) ? exit : undefined;
  const kind = d?.terminated
    ? "quenched"
    : code !== undefined
      ? code === 0
        ? "exited"
        : "crashed"
      : signal
        ? "crashed"
        : "unknown";
  return {
    kind,
    at,
    ...(code !== undefined ? { code } : {}),
    ...(signal ? { signal } : {}),
    ...(d?.terminated ? { by: d.terminated } : {}),
    ...(session ? { session } : {}),
  };
}

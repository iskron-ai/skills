// One restoration mark belongs to at most one in-flight POST per bridge session.
import { scoped } from "../shared/scope.ts";
import type { JsonRpcMessage } from "./types.ts";

const state = scoped(() => ({ pending: 0, serial: 0, active: false }));

export function armRestored(): void {
  state.pending = ++state.serial;
}

export async function withRestoredCarrier(
  run: (carrier: {
    carry: () => boolean;
    answer: (message: JsonRpcMessage) => void;
  }) => Promise<void>,
  request: JsonRpcMessage,
): Promise<void> {
  let serial = 0;
  try {
    await run({
      carry() {
        if (!serial && state.pending && !state.active) {
          serial = state.pending;
          state.active = true;
        }
        return !!serial;
      },
      answer(message) {
        if (
          serial &&
          request.id !== undefined &&
          message.id === request.id &&
          (message.result !== undefined || message.error !== undefined) &&
          state.pending === serial
        )
          state.pending = 0;
      },
    });
  } finally {
    if (serial) state.active = false;
  }
}

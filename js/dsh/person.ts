// A human input belongs to the root session, never to a seat selected by directory.
import { seamSocketPath } from "../shared/seam-entrance.ts";
import { sendHook } from "../shared/seam-hook-client.ts";
import { VERSION } from "../shared/version.ts";

export function personSaid(authDir: string, session: string, observedAt: string): void {
  void sendHook(
    seamSocketPath(authDir),
    process.cwd(),
    `v${VERSION}+dsh-person`,
    { harness: "dsh", event: "UserPromptSubmit", session_id: session, observed_at: observedAt },
    500,
  ).catch(() => null);
}

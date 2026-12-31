// Full message envelopes from #10167 v15 (server 0.181.0), not room records; addresses — public
// (#15404, #15406).
import { delivery, ME } from "./room-frames.mjs";

const RECIPIENT = { realm: "r5", standing_seq: 906, standing: "@h:recipient", karta_seq: 163 };
export const clockNotice = (notice = "card_unanswered", data = {}) => ({
  type: "message",
  id: `clock-${notice}`,
  ...delivery(`clock-${notice}`),
  received_at: "2026-11-10T12:10:00Z",
  stale: false,
  content_type: "text/plain",
  to_standing: ME,
  karta_seq: 48,
  provenance: {
    via: "platform",
    auth: "none",
    notice,
    notice_data: {
      room: { seq: 4330, realm: "r5" },
      entry_id: 41,
      key: "clock-key",
      ...(notice === "card_unanswered"
        ? {
            to: RECIPIENT,
            listening: false,
            last_act_at: "2026-11-10T12:00:00Z",
            role_called: true,
          }
        : {
            holder: RECIPIENT,
            due_at: "2026-11-10T12:05:00Z",
            escalated: false,
          }),
      ...data,
    },
  },
  body: "SERVER-BODY-NOT-A-SOURCE-OF-FACTS",
});

export const legacyClockBatch = (kind, neighbour) => ({
  kind,
  frames: [
    clockNotice(),
    neighbour,
    clockNotice("line_due", { escalated: true }),
    { type: "future-frame", id: "unknown", body: { raw: "RAW-UNKNOWN-TYPE" } },
    { type: "message", id: "unshown", body: "UNSHOWN-BODY" },
  ],
  body: { head: "BATCH-HEAD", shown: [2, 1, 0, 3], incomplete: true },
  text: 'OLD-TEXT-RAW-BODY {"raw":"RAW-LEGACY-BODY"}',
});

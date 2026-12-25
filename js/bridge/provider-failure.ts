// A failed turn can leave a perfectly live socket (#15091). Only the channel's own
// invitations and the launch basis can be refused, never addresses from model text.
import { apiBase } from "../shared/api/door.ts";
import type { Frame } from "../shared/channel.ts";
import { OPENCODE_CLIENT } from "../shared/clients.ts";
import { LIMIT_MS, providerInvite, RATE_LIMIT } from "../shared/provider-limit.ts";
import { scoped } from "../shared/scope.ts";
import { harnessName } from "./client.ts";
import { H } from "./holdstate.ts";
import { refuseCall } from "./orchestra-refuse-post.ts";
import { launchPairOf } from "./spawned-for.ts";
import { publishedStatus, publishStatus } from "./status.ts";
import { log } from "./streams.ts";
import { bearer, state } from "./transport.ts";

type Call = { realm: string; room: string; invite: number };
const S = scoped(() => ({
  calls: new Map<string, Call>(),
  sent: new Set<string>(),
  until: 0,
  first: true,
  previous: "",
  line: "",
  timer: undefined as ReturnType<typeof setTimeout> | undefined,
  publishing: Promise.resolve(),
}));

function refuse(key: string, c: Call, attempt = 0): void {
  const url = H.currentUrl;
  const token = bearer();
  if (!url || !token || S.sent.has(key)) return;
  S.sent.add(key);
  void refuseCall(apiBase(url), token)(c.realm, c.room, c.invite, RATE_LIMIT)
    .then(({ fate }) => {
      if (fate === "unreached" && attempt < 2) {
        const delay = 1000 * (attempt + 1);
        setTimeout(() => {
          if (H.currentUrl !== url || S.until <= Date.now() || S.calls.get(key) !== c) return;
          S.sent.delete(key);
          refuse(key, c, attempt + 1);
        }, delay).unref();
      } else S.calls.delete(key);
    })
    .catch((e) => log(String(e)));
}

function remember(c: Call): void {
  if (!c.realm || !c.room || !Number.isSafeInteger(c.invite) || c.invite <= 0) return;
  const key = JSON.stringify([c.realm, c.room, c.invite]);
  if (S.sent.has(key) || S.calls.has(key)) return;
  S.calls.set(key, c);
  if (S.until > Date.now()) refuse(key, c);
}

export function noteProviderInvite(frame: Frame): void {
  if (frame.event_kind !== "room.invite" || harnessName() !== OPENCODE_CLIENT) return;
  const call = providerInvite(frame);
  if (call) remember(call);
}

function status(line: string): void {
  const key = H.currentKey;
  S.publishing = S.publishing
    .then(async () => {
      if (!key || key !== H.currentKey) return;
      if (line) {
        if (!S.line) S.previous = publishedStatus();
        S.line = line;
        const result = await publishStatus(line);
        if (!result.ok) log("provider.rate-limit: status unavailable");
      } else {
        if (S.line && publishedStatus() === S.line) await publishStatus(S.previous);
        S.line = "";
      }
    })
    .catch((e) => log(String(e)));
}

function recover(): void {
  clearTimeout(S.timer);
  S.until = 0;
  S.sent.clear();
  status("");
}

export function providerPulse(p: Record<string, unknown>): void {
  if (harnessName() !== OPENCODE_CLIENT) return;
  if (p.state === "idle" && p.turn_at && !p.limited_until) {
    S.calls.clear();
    S.first = false;
    if (S.until) recover();
    return;
  }
  if (p.state !== "failed" && !p.limited_until) return;
  const until = Number(p.limited_until);
  if (!Number.isFinite(until) || until <= Date.now() || until > Date.now() + LIMIT_MS) return;
  if (S.first && state.standing) {
    const pair = launchPairOf(state.standing);
    if (pair) remember({ realm: state.standing.realm, ...pair });
    S.first = false;
  }
  if (until !== S.until) {
    S.until = until;
    clearTimeout(S.timer);
    S.timer = setTimeout(recover, until - Date.now());
    S.timer.unref?.();
    status(RATE_LIMIT + " → " + new Date(until).toISOString());
  }
  for (const [key, c] of S.calls) refuse(key, c);
}

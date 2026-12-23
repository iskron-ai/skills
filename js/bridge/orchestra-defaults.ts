// What a launcher description says when the bridge writes it by itself (graph @nks/nks-dev, nodes
// #14646, #10096): the one table of its values. A harness absent from its adapter's row is not
// offered by default: pi has no confirmations at all and bb knows only its full mode; agy
// outside bb rises only with its confirmations skipped. The person widens their own card.
import type { Adapter } from "./orchestra-launcher-types.ts";

/** The reserved model of an offer: the harness takes its own, the launch names none. */
export const DEFAULT_MODEL = "default";

export const LAUNCHER_DEFAULTS: {
  limit: number;
  models: string[];
  /** adapter → harness → the offer's own keys beside its models. */
  offers: Record<Adapter, Record<string, Record<string, string>>>;
} = {
  limit: 3,
  models: [DEFAULT_MODEL],
  offers: {
    bb: {
      opencode: { permission_mode: "accept-edits" },
      agy: { permission_mode: "accept-edits" },
      claude: { permission_mode: "auto" },
      codex: { permission_mode: "auto" },
    },
    orca: { opencode: {} },
    bridge: {
      claude: { permission_mode: "acceptEdits" },
      codex: { sandbox: "workspace-write" },
      dsh: {},
    },
  },
};

/** The launch's model flag; none for the harness's own model. */
export const modelFlag = (model: string, flag = "--model"): string[] =>
  model === DEFAULT_MODEL ? [] : [flag, model];

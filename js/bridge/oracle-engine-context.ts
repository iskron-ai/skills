import { type OracleClientContext, type OracleSessionContext } from "./oracle-context.ts";
import {
  type OracleEngineClientContext,
  type OracleEngineSessionContext,
} from "./oracle-engine.ts";

export function engineClientContext(c: OracleClientContext): OracleEngineClientContext {
  return {
    graph: c.graph,
    holon: c.holon,
    role: c.role,
    seat: c.seat,
    git_status: c.git_status,
    transcript_tail: c.transcript_tail,
    saw_exec: c.saw_exec,
    session_id: c.session_id,
    trigger: c.trigger,
    turn_fingerprint: c.turn_fingerprint,
    mediator_chain: c.mediator_chain?.slice(),
    actor_tier: c.actor_tier,
  };
}

export function engineSessionContext(c: OracleSessionContext): OracleEngineSessionContext {
  return {
    sessionKey: c.sessionKey,
    harnessSessionId: c.harnessSessionId,
    dir: c.dir,
    binding: {
      graph: c.binding.graph,
      repository: c.binding.repository,
      subpath: c.binding.subpath,
      holon: c.binding.holon,
      agent_role: c.binding.agent_role,
      rituals: c.binding.rituals,
      experimental: c.binding.experimental,
    },
    realm: c.realm,
    holon: c.holon,
    role: c.role,
    seat: c.seat,
    history: c.history.map((turn) => ({
      at: turn.at,
      mode: turn.mode,
      model: turn.model,
      intent: turn.intent,
      provenance: turn.provenance,
      readNodes: turn.readNodes.slice(),
      writtenNodes: turn.writtenNodes.slice(),
      answer: turn.answer,
    })),
    gitSummary: c.gitSummary,
    transcriptTail: c.transcriptTail,
    transcriptPresent: c.transcriptPresent,
    transcriptSawExec: c.transcriptSawExec,
    transcriptHasUserTurn: c.transcriptHasUserTurn,
  };
}

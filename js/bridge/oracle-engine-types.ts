// Bundle contract v1 (graph @nks/nks-dev, #13345).
import { type Lang } from "../delivery/index.ts";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };
export type GraphOp = "look" | "search" | "semantic_search" | "orient";
export interface RawGraphTransport {
  read(
    request: { op: GraphOp; args: JsonObject },
    signal: AbortSignal,
  ): Promise<{
    structuredContent?: Json;
    isError?: boolean;
  }>;
}
export interface ModelRequest {
  model: "deepseek-4.1-flash" | "glm-5.3-flash";
  system: string;
  input: Json;
  outputSchema: JsonObject;
  maxOutputTokens: number;
}
export interface ModelPort {
  generate(
    request: ModelRequest,
    signal: AbortSignal,
  ): Promise<{
    text: string;
    usage: { inputTokens: number | null; outputTokens: number | null };
  }>;
}
export interface RunRequest {
  runId: string;
  realm: string;
  what: string;
  why: string;
  provenance: string;
  language: Lang;
  caller?: { karta?: string; holon?: string; showRefs?: boolean; sessionTail?: string };
}
export interface RunControl {
  signal: AbortSignal;
  budget: { maxGraphReads: number; maxModelCalls: number; maxOutputTokens: number };
  onTrace?: (event: unknown) => void;
}
export type RunResult =
  | {
      kind: "answer" | "absence";
      text: string;
      supports: unknown;
      checked: unknown;
      ceiling: unknown;
      pendulum: unknown;
      overlayDelta: unknown;
      trace: unknown;
    }
  | { kind: "unsupported" | "failed" | "cancelled"; code: string; message: string; trace: unknown };
export interface OracleBundle {
  ORACLE_ENGINE_API_VERSION: 1;
  DEFAULT_MICRO_SKILLS: unknown;
  ORACLE_ENGINE_MICRO_SKILLS: unknown;
  createGraphPort(raw: RawGraphTransport, options: { rawDataVersion: "v1" }): unknown;
  createOverlayGraphPort(base: unknown): unknown;
  createOracleEngine(ports: { graph: unknown; model: ModelPort; skills: unknown }): {
    routes: readonly string[];
    run(request: RunRequest, control: RunControl): Promise<RunResult>;
  };
}

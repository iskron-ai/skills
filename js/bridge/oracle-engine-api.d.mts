export type Json = null | boolean | number | string | readonly Json[] | JsonObject;
export interface JsonObject {
    readonly [key: string]: Json;
}
type NonEmpty<T> = readonly [T, ...T[]];
export interface NodeRef {
    readonly realm: string;
    readonly seq: number;
}
export type VersionedNodeRef = NodeRef & {
    readonly version: string;
};
export type ModelSlotRole = 'classifier' | 'oracle_read' | 'oracle';
export type TactMaturity = 'kalpita' | 'anumita' | 'pramanita';
export type TactAttention = 'recall' | 'awareness' | 'reflection';
export type TactId = 'oracle-root' | 'weigh-standing' | 'locator' | 'focus-search' | 'deepen-links' | 'judge-supports' | 'assert-pramiti' | 'draft-pramiti' | 'verify-wave' | 'fallback-resolve' | 'compose-return';
export type MicroSkillStage = 'situation' | 'L0' | 'L2' | 'L3' | 'L4';
export type Stage = MicroSkillStage | 'fallback' | 'materialize' | TactId;
export type Route = 'locator' | 'assert' | 'weave' | 'falsify';
export interface CallerStanding {
    readonly standing: string;
    readonly role?: NodeRef;
    readonly holon?: NodeRef;
    readonly tier?: 'person' | 'chief' | 'architect' | 'steward' | 'worker' | 'unknown';
    readonly instruments?: readonly string[];
}
export interface RunRequest {
    readonly runId: string;
    readonly realm: string;
    readonly what: string;
    readonly why: string;
    readonly provenance: string;
    readonly language: 'ru' | 'en';
    readonly route?: Route;
    readonly showRefs?: boolean;
    readonly callerStanding?: CallerStanding;
}
export interface RunBudget {
    readonly maxGraphReads: number;
    readonly maxModelCalls: number;
    readonly maxOutputTokens: number;
}
export interface RunControl {
    readonly signal: AbortSignal;
    readonly budget: RunBudget;
    readonly onTrace?: (event: TraceEvent) => void;
}
export interface RawGraphCall {
    readonly op: 'look' | 'search' | 'semantic_search' | 'orient';
    readonly args: JsonObject;
}
export type BatchWriteAction = 'add_phenomenon' | 'add_kriya' | 'add_vimarsha' | 'add_karta' | 'add_holon' | 'add_bianhua' | 'arrow_link' | 'arrow_update' | 'arrow_delete' | 'arrow_reconnect' | 'update_node' | 'delete_node';
export interface BatchWriteOperation {
    readonly action: BatchWriteAction;
    readonly params: JsonObject;
}
export interface RawGraphWriteCall {
    readonly op: 'batch';
    readonly args: {
        readonly realm: string;
        readonly reasoning: string;
        readonly operations: readonly BatchWriteOperation[];
    };
}
export interface RawGraphTransport {
    read(call: RawGraphCall, signal: AbortSignal): Promise<{
        readonly structuredContent?: Json;
        readonly isError?: boolean;
    }>;
    write?(call: RawGraphWriteCall, signal: AbortSignal): Promise<{
        readonly structuredContent?: Json;
        readonly isError?: boolean;
    }>;
}
export interface NodeRead {
    readonly node: VersionedNodeRef;
    readonly body: 'complete' | 'partial' | 'not_returned';
}
interface QueryReceiptBase {
    readonly id: string;
    readonly stage: Stage;
    readonly call: RawGraphCall;
}
export type CompleteQueryReceipt = QueryReceiptBase & {
    readonly status: 'complete';
    readonly coverage: 'requested_node' | 'requested_neighborhood' | 'requested_page' | 'exhausted_selection';
    readonly nodeReads: readonly NodeRead[];
};
export type CheckedQueryReceipt = CompleteQueryReceipt | (QueryReceiptBase & {
    readonly status: 'partial';
    readonly nodeReads: readonly NodeRead[];
    readonly limitations: NonEmpty<string>;
}) | (QueryReceiptBase & {
    readonly status: 'failed';
    readonly code: string;
    readonly message: string;
}) | (QueryReceiptBase & {
    readonly status: 'cancelled' | 'unconfirmed';
    readonly message: string;
});
export interface PathStep {
    readonly source: VersionedNodeRef;
    readonly target: VersionedNodeRef;
    readonly arrowType: string;
    readonly edgeVersion: string;
    readonly sense: string | null;
    readonly traversal: 'forward' | 'backward';
}
export interface Support {
    readonly node: VersionedNodeRef;
    readonly readReceiptId: string;
    readonly path: readonly PathStep[];
}
export interface Ceiling {
    readonly kind: 'record_only';
    readonly limitations: readonly string[];
}
export type EpistemicMode = 'kalpita' | 'anumita' | 'pratyakshita' | 'pramanita' | 'badhita';
export type OnticMode = 'vartamana' | 'anagata' | 'atita' | 'vikalpa' | 'nashta';
export type VolitiveMode = 'chanda' | 'adhimoksha' | 'upeksha' | 'virodha' | 'visarjana';
export type VimarshaSeamKind = 'cross_boundary' | 'volitive_ceiling';
export interface PramitiDeltaOp {
    readonly op: 'add_node' | 'update_node' | 'add_arrow' | 'add_vimarsha';
    readonly target?: string;
    readonly basisVersion?: number;
    readonly nodeType?: 'phenomenon' | 'kriya' | 'vimarsha' | 'holon' | 'karta' | 'bianhua';
    readonly givenAs?: 'ding' | 'sachverhalt' | 'sinn' | 'bildung' | 'vollzug' | 'grundsatz';
    readonly epistemicMode?: EpistemicMode;
    readonly onticMode?: OnticMode;
    readonly volitiveMode?: VolitiveMode;
    readonly seamKind?: VimarshaSeamKind;
    readonly sense?: string;
    readonly reasoning: string;
    readonly args: JsonObject;
}
export interface SecretaryCall {
    readonly kind: 'verify_carrier' | 'confirm_with_owner' | 'handover_case' | 'follow_up_check';
    readonly summary: string;
    readonly targetRole?: string;
    readonly nodeRef?: NodeRef;
}
export interface DeltaCheckWarning {
    readonly code: string;
    readonly severity: 'error' | 'warning';
    readonly target: string;
    readonly message: string;
}
export interface PhenomenonRef {
    readonly id: string;
    readonly kind: 'situated_request' | 'weighed_standing' | 'locator_query' | 'working_frame' | 'search_spec' | 'candidate_pool' | 'node_read_demand' | 'read_node_pool' | 'demand' | 'read_supports' | 'judged_supports' | 'bounded_absence' | 'pramiti_delta' | 'applied_delta_wave' | 'secretary_call' | 'fallback_resolution' | 'locator_result';
}
export interface RoutingReceipt {
    readonly route_id: Route | 'fallback';
    readonly maturity: TactMaturity;
    readonly fell_back: boolean;
    readonly fallback_reason: string | null;
    readonly intent_cluster: string | null;
}
export interface TraceEvent {
    readonly runId: string;
    readonly sequence: number;
    readonly stage: Stage;
    readonly tactId?: TactId;
    readonly maturity?: TactMaturity;
    readonly phase: 'start' | 'finish' | 'error' | 'cancelled';
    readonly methodology: NonEmpty<VersionedNodeRef>;
    readonly consumed: readonly PhenomenonRef[];
    readonly produced: readonly PhenomenonRef[];
    readonly queryReceiptIds: readonly string[];
    readonly role: ModelSlotRole | null;
    readonly model: string | null;
    readonly usage: ModelUsage | null;
    readonly summary: string;
}
interface RunCommon {
    readonly runId: string;
    readonly route: Route | 'fallback';
    readonly routing: RoutingReceipt;
    readonly checked: readonly CheckedQueryReceipt[];
    readonly ceiling: Ceiling;
    readonly trace: readonly TraceEvent[];
}
export type RunResult = RunCommon & ({
    readonly kind: 'answer';
    readonly route: 'locator' | 'fallback';
    readonly text: string;
    readonly supports: NonEmpty<Support>;
} | {
    readonly kind: 'absence';
    readonly route: 'locator';
    readonly text: string;
    readonly supports: readonly Support[];
    readonly criterion: string;
    readonly expected: {
        readonly holon: NodeRef;
        readonly steward: NodeRef;
    };
    readonly basisQueryIds: NonEmpty<string>;
} | {
    readonly kind: 'asserted';
    readonly route: 'assert';
    readonly text: string;
    readonly supports: readonly Support[];
    readonly committedOps: readonly PramitiDeltaOp[];
    readonly secretaryCalls: readonly SecretaryCall[];
    readonly checks: readonly DeltaCheckWarning[];
} | {
    readonly kind: 'fallback';
    readonly route: 'fallback';
    readonly text: string;
    readonly supports: readonly Support[];
    readonly fallbackReason: string;
    readonly intentCluster: string;
} | {
    readonly kind: 'unsupported';
    readonly code: 'route_not_implemented' | 'outside_record_scope';
    readonly message: string;
} | {
    readonly kind: 'failed';
    readonly code: string;
    readonly message: string;
} | {
    readonly kind: 'cancelled';
    readonly code: 'aborted';
    readonly message: string;
});
export interface ModelUsage {
    readonly inputTokens: number | null;
    readonly outputTokens: number | null;
}
export interface ModelGenerateRequest {
    readonly role: ModelSlotRole;
    readonly system: string;
    readonly input: Json;
    readonly outputSchema: JsonObject;
    readonly maxOutputTokens: number;
}
export interface ModelGenerateResult {
    readonly text: string;
    readonly model: string;
    readonly usage: ModelUsage;
}
export interface ModelPort {
    generate(request: ModelGenerateRequest, signal: AbortSignal): Promise<ModelGenerateResult>;
}
export interface MicroSkill {
    readonly ref: VersionedNodeRef;
    readonly body: string;
}
export type MicroSkillMap = {
    readonly [S in MicroSkillStage]: MicroSkill;
};
export interface TactPromptCatalog {
    readonly locale: 'ru' | 'en';
    readonly tacts: {
        readonly 'weigh-standing': {
            readonly system: string;
        };
        readonly 'focus-search': {
            readonly system: string;
        };
        readonly 'deepen-links': {
            readonly select: string;
            readonly follow: string;
        };
        readonly 'judge-supports': {
            readonly system: string;
        };
        readonly 'draft-pramiti': {
            readonly system: string;
        };
        readonly 'verify-wave': {
            readonly system: string;
        };
        readonly 'fallback-resolve': {
            readonly system: string;
        };
        readonly 'compose-return': {
            readonly system: string;
        };
    };
    readonly prasnas: {
        readonly route_locator: string;
        readonly route_assert: string;
        readonly route_fallback: string;
        readonly route_unsupported: string;
        readonly search_ready: string;
        readonly outside_record_scope: string;
        readonly need_more_reads: string;
        readonly reformulate_search: string;
        readonly ready_to_judge: string;
        readonly supports_judged: string;
        readonly need_absence_check: string;
        readonly draft_ready: string;
        readonly volitive_ceiling_hit: string;
        readonly commit_delta: string;
        readonly revise_delta: string;
        readonly abort_delta: string;
        readonly pramiti_asserted: string;
        readonly fallback_resolved: string;
        readonly return_composed: string;
    };
    readonly labels: {
        readonly recordedPlan: string;
        readonly refutedRecord: string;
        readonly historicalRecord: string;
        readonly inRecord: string;
        readonly readBackward: string;
        readonly contradiction: string;
        readonly ceilingRecordOnly: string;
        readonly fallbackCeiling: string;
        readonly fallbackCluster: string;
        readonly assertedHeading: string;
        readonly secretaryCallsHeading: string;
        readonly assertCeiling: string;
    };
}
export type BilingualPromptCatalog = Readonly<Record<'ru' | 'en', TactPromptCatalog>>;
declare const graphPortBrand: unique symbol;
declare const overlayPortBrand: unique symbol;
export interface GraphPort {
    readonly [graphPortBrand]: 'GraphPort';
}
export interface OverlayGraphPort extends GraphPort {
    readonly [overlayPortBrand]: 'OverlayGraphPort';
}
export type PreparationError = Error & {
    readonly code: 'preparation_error';
    readonly issues: NonEmpty<string>;
};
export interface EngineOptions {
    readonly graph: GraphPort;
    readonly model: ModelPort;
    readonly skills?: Readonly<MicroSkillMap>;
    readonly prompts?: BilingualPromptCatalog;
}
export interface OracleEngine {
    readonly routes: readonly Route[];
    run(request: RunRequest, control: RunControl): Promise<RunResult>;
}
export declare const ORACLE_ENGINE_API_VERSION: 1;
export declare const ORACLE_ENGINE_MICRO_SKILLS: Readonly<MicroSkillMap>;
export declare const TACT_PROMPT_CATALOG: BilingualPromptCatalog;
export declare function createGraphPort(raw: RawGraphTransport, options: {
    readonly rawDataVersion: 'v1';
}): GraphPort;
export declare function createOverlayGraphPort(base: GraphPort): OverlayGraphPort;
export declare function createOracleEngine(options: EngineOptions): OracleEngine;
export {};

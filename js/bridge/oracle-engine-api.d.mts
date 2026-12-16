export type Json = null | boolean | number | string | readonly Json[] | JsonObject
export type JsonObject = { readonly [key: string]: Json }
type NonEmpty<T> = readonly [T, ...T[]]
export type NodeRef = { readonly realm: string; readonly seq: number }
export type VersionedNodeRef = NodeRef & { readonly version: string }
export type Stage = 'situation' | 'L0' | 'L1' | 'L2' | 'L3' | 'L4'
export type Route = 'locator' | 'assert' | 'weave' | 'falsify'
export type PlatformModel = 'deepseek-4.1-flash' | 'glm-5.3-flash'

export type RunRequest = {
  readonly runId: string
  readonly realm: string
  readonly what: string
  readonly why: string
  readonly provenance: string
  readonly route: Route
  readonly language: 'ru' | 'en'
}
export type RunBudget = {
  readonly maxGraphReads: number
  readonly maxModelCalls: number
  readonly maxOutputTokens: number
}
export type RunControl = {
  readonly signal: AbortSignal
  readonly budget: RunBudget
  readonly onTrace?: (event: TraceEvent) => void
}
export type RawGraphCall = {
  readonly op: 'look' | 'search' | 'semantic_search' | 'orient'
  readonly args: JsonObject
}
export interface RawGraphTransport {
  read(call: RawGraphCall, signal: AbortSignal): Promise<{
    readonly structuredContent?: Json
    readonly isError?: boolean
  }>
}
export type NodeRead = {
  readonly node: VersionedNodeRef
  readonly body: 'complete' | 'partial' | 'not_returned'
}
type QueryReceiptBase = {
  readonly id: string
  readonly stage: Stage
  readonly call: RawGraphCall
}
export type CompleteQueryReceipt = QueryReceiptBase & {
  readonly status: 'complete'
  readonly coverage:
    | 'requested_node'
    | 'requested_neighborhood'
    | 'requested_page'
    | 'exhausted_selection'
  readonly nodeReads: readonly NodeRead[]
}
export type CheckedQueryReceipt =
  | CompleteQueryReceipt
  | (QueryReceiptBase & {
      readonly status: 'partial'
      readonly nodeReads: readonly NodeRead[]
      readonly limitations: NonEmpty<string>
    })
  | (QueryReceiptBase & {
      readonly status: 'failed'
      readonly code: string
      readonly message: string
    })
  | (QueryReceiptBase & {
      readonly status: 'cancelled' | 'unconfirmed'
      readonly message: string
    })
export type PathStep = {
  readonly source: VersionedNodeRef
  readonly target: VersionedNodeRef
  readonly arrowType: string
  readonly edgeVersion: string
  readonly sense: string | null
  readonly traversal: 'forward' | 'backward'
}
export type Support = {
  readonly node: VersionedNodeRef
  readonly readReceiptId: string
  readonly path: readonly PathStep[]
}
export type Ceiling = {
  readonly kind: 'record_only'
  readonly limitations: readonly string[]
}
export type PhenomenonRef = {
  readonly id: string
  readonly kind:
    | 'working_frame'
    | 'search_spec'
    | 'candidate_pool'
    | 'demand'
    | 'read_supports'
    | 'judged_supports'
    | 'locator_result'
}
export type TraceEvent = {
  readonly runId: string
  readonly sequence: number
  readonly stage: Stage
  readonly phase: 'start' | 'finish' | 'error' | 'cancelled'
  readonly methodology: NonEmpty<VersionedNodeRef>
  readonly consumed: readonly PhenomenonRef[]
  readonly produced: readonly PhenomenonRef[]
  readonly queryReceiptIds: readonly string[]
  readonly model: PlatformModel | null
  readonly usage: ModelUsage | null
  readonly summary: string
}
type RunCommon = {
  readonly runId: string
  readonly route: Route
  readonly checked: readonly CheckedQueryReceipt[]
  readonly ceiling: Ceiling
  readonly trace: readonly TraceEvent[]
}
export type RunResult = RunCommon & (
  | {
      readonly kind: 'answer'
      readonly route: 'locator'
      readonly text: string
      readonly supports: NonEmpty<Support>
    }
  | {
      readonly kind: 'absence'
      readonly route: 'locator'
      readonly text: string
      readonly supports: readonly Support[]
      readonly criterion: string
      readonly expected: { readonly holon: NodeRef; readonly steward: NodeRef }
      readonly basisQueryIds: NonEmpty<string>
    }
  | {
      readonly kind: 'unsupported'
      readonly code: 'route_not_implemented' | 'outside_record_scope'
      readonly message: string
    }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string }
  | { readonly kind: 'cancelled'; readonly code: 'aborted'; readonly message: string }
)
export type ModelUsage = {
  readonly inputTokens: number | null
  readonly outputTokens: number | null
}
export type ModelGenerateRequest = {
  readonly model: PlatformModel
  readonly system: string
  readonly input: Json
  readonly outputSchema: JsonObject
  readonly maxOutputTokens: number
}
export type ModelGenerateResult = {
  readonly text: string
  readonly usage: ModelUsage
}
export interface ModelPort {
  generate(request: ModelGenerateRequest, signal: AbortSignal): Promise<ModelGenerateResult>
}
export type MicroSkill = { readonly ref: VersionedNodeRef; readonly body: string }
export type MicroSkillMap = { readonly [S in Stage]: MicroSkill }
declare const graphPortBrand: unique symbol
declare const overlayPortBrand: unique symbol
export interface GraphPort { readonly [graphPortBrand]: 'GraphPort' }
export interface OverlayGraphPort extends GraphPort {
  readonly [overlayPortBrand]: 'OverlayGraphPort'
}
export type PreparationError = Error & {
  readonly code: 'preparation_error'
  readonly issues: NonEmpty<string>
}
export type EngineOptions = {
  readonly graph: GraphPort
  readonly model: ModelPort
  readonly skills: Readonly<MicroSkillMap>
}
export interface OracleEngine {
  readonly routes: readonly Route[]
  run(request: RunRequest, control: RunControl): Promise<RunResult>
}
export declare const ORACLE_ENGINE_API_VERSION: 1
export declare const ORACLE_ENGINE_MICRO_SKILLS: Readonly<MicroSkillMap>
export declare function createGraphPort(
  raw: RawGraphTransport, options: { readonly rawDataVersion: 'v1' }
): GraphPort
export declare function createOverlayGraphPort(base: GraphPort): OverlayGraphPort
export declare function createOracleEngine(options: EngineOptions): OracleEngine

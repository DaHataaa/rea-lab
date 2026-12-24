/** Shared TypeScript types for the Rea Studio <-> Rust engine protocol. */

export interface Diagnostic {
  line: number;
  severity: "error" | "warning" | "info";
  message: string;
}

export interface InitInfo {
  line: number;
  raw: string;
}

export interface ReactionInfo {
  name: string;
  line: number;
  raw: string;
  lhs: string;
  rhs: string;
  reactants: string[];
  products: string[];
  conditions: string;
  rate: string | null;
  candidate: boolean;
}

export interface ClaimInfo {
  kind: string;
  name: string;
  line: number;
  raw: string;
}

export interface ParseResult {
  ok: boolean;
  network: string | null;
  species: string[];
  inits: InitInfo[];
  reactions: ReactionInfo[];
  candidates: ReactionInfo[];
  claims: ClaimInfo[];
  diagnostics: Diagnostic[];
  lines: number;
}

export interface ModelFile {
  path: string;
  name: string;
  group: string;
  species: number;
  reactions: number;
  claims: number;
}

export interface ModuleStatus {
  name: string;
  ok: boolean;
}

export interface VerifyResult {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  elapsedMs: number;
  targetModules: string[];
  moduleStatuses: ModuleStatus[];
}

export interface WorkspaceInfo {
  root: string;
  models: ModelFile[];
  leanAvailable: boolean;
  leanVersion: string | null;
}

export interface CheckCertResult {
  ok: boolean;
  exitCode: number | null;
  output: string;
  elapsedMs: number;
  certificateJson: string | null;
}

export interface AxiomAuditResult {
  ok: boolean;
  exitCode: number | null;
  output: string;
  elapsedMs: number;
}

export interface CertificateClaim {
  kind: string;
  name: string;
  theorem: string;
  description: string;
  payload: unknown;
  lean: string;
}

export interface CertificateModule {
  name: string;
  module: string;
  init: number[];
  claims: CertificateClaim[];
}

export interface CertDocument {
  schema: string;
  network: string;
  species: string[];
  reactions: unknown[];
  scenarios: number[][];
  modules: CertificateModule[];
}

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
  contentType: string;
  kind: string;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseName: string;
  releaseUrl: string;
  publishedAt: string;
  body: string;
  recommendedAsset: ReleaseAsset | null;
  assets: ReleaseAsset[];
}

export interface DownloadResult {
  ok: boolean;
  path: string;
  bytes: number;
  message: string;
}

export interface InstallNowResult {
  ok: boolean;
  path: string;
  bytes: number;
  message: string;
  requiresExit: boolean;
  autoRestart: boolean;
}

export interface StateNode {
  id: number;
  state: number[];
  deadlock: boolean;
  enabled: number[];
}

export interface StateEdge {
  source: number;
  target: number;
  reaction: number;
  reactionName: string;
}

export interface SimStep {
  step: number;
  reaction: number | null;
  reactionName: string | null;
  state: number[];
  time: number;
}

export interface SimulationResult {
  network: string;
  species: string[];
  trace: SimStep[];
  totalTime: number;
  deadlocked: boolean;
  requestedSteps: number;
  seed: number;
}

export interface EnsemblePoint {
  time: number;
  mean: number[];
  p10: number[];
  p50: number[];
  p90: number[];
}

export interface EnsembleSpeciesSummary {
  name: string;
  finalMean: number;
  finalStd: number;
  finalMin: number;
  finalMax: number;
}

export interface EnsembleResult {
  network: string;
  species: string[];
  runs: number;
  requestedSteps: number;
  seed: number;
  gridPoints: number;
  horizon: number;
  points: EnsemblePoint[];
  summaries: EnsembleSpeciesSummary[];
  deadlockRuns: number;
  meanEvents: number;
  meanTotalTime: number;
}

export interface OdePoint {
  time: number;
  state: number[];
}

export interface OdeResult {
  network: string;
  species: string[];
  trace: OdePoint[];
  totalTime: number;
  steps: number;
  method: string;
}

export interface StateCycle {
  nodes: number[];
  edges: number[];
}

export interface StateSpaceResult {
  network: string;
  species: string[];
  reactionNames: string[];
  states: StateNode[];
  edges: StateEdge[];
  initial: number;
  deadlocks: number[];
  hasCycle: boolean;
  cycle: StateCycle | null;
  truncated: boolean;
  initIndex: number;
  availableInits: number;
}

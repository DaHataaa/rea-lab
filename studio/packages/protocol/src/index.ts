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
}

export interface VerifyResult {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  elapsedMs: number;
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

export interface StateSpaceResult {
  network: string;
  species: string[];
  reactionNames: string[];
  states: StateNode[];
  edges: StateEdge[];
  initial: number;
  deadlocks: number[];
  hasCycle: boolean;
  truncated: boolean;
  initIndex: number;
  availableInits: number;
}

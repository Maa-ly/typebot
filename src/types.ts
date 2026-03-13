export type SubmissionMode = "draft" | "github-api" | "github-web";

export interface AppConfig {
  targetRepo: TargetRepoConfig;
  bountyRepo: BountyRepoConfig;
  pollIntervalMinutes: number;
  artifactsDir: string;
  stateFile: string;
  runtime: RuntimeConfig;
  github: GitHubConfig;
  submission: SubmissionConfig;
}

export interface TargetRepoConfig {
  url: string;
  ref: string;
  dir: string;
  installCommand: string[];
  launchCommand: string[];
}

export interface BountyRepoConfig {
  owner: string;
  repo: string;
  project: string;
  exampleIssueNumber: number;
}

export interface RuntimeConfig {
  mcpHost: string;
  mcpPort: number;
  startTimeoutMs: number;
  missionTimeoutMs: number;
  screenRecordingMaxSeconds: number;
  recordingDisplay: number;
}

export interface GitHubConfig {
  tokenEnv: string;
  usernameEnv: string;
  evidenceRepoEnv: string;
  evidenceRepoDefaultName: string;
  evidenceBranch: string;
  candidateSearchSize: number;
  duplicateThreshold: number;
}

export interface SubmissionConfig {
  mode: SubmissionMode;
  headless: boolean;
  playwrightUserDataDir: string;
  newIssueUrl: string;
}

export interface BotState {
  lastSeenCommit?: string;
  lastRunAt?: string;
}

export interface SyncResult {
  headSha: string;
  changedFiles: string[];
  freshClone: boolean;
}

export interface BrowserErrorRecord {
  type: string;
  message: string;
  at: string;
}

export interface SystemInfo {
  os: string;
  cpu: string;
  ramGb: number;
  commitSha: string;
}

export interface BugCandidate {
  missionId: string;
  shortTitle: string;
  description: string;
  stepsToReproduce: string[];
  expectedBehavior: string;
  actualBehavior: string;
  searchHints: string[];
  notes: string[];
}

export interface MissionContext {
  config: AppConfig;
  repoDir: string;
  commitSha: string;
  artifactDir: string;
  systemInfo: SystemInfo;
  page: MissionPage;
}

export interface MissionPage {
  resetToWelcome(): Promise<void>;
  focusMainWindow(): Promise<void>;
  ensureErrorHooks(): Promise<void>;
  clearErrors(): Promise<void>;
  getErrors(): Promise<BrowserErrorRecord[]>;
  waitForText(text: string, timeoutMs?: number): Promise<void>;
  clickByText(text: string): Promise<void>;
  fillByLabel(labelText: string, value: string): Promise<void>;
  runJs<T>(script: string): Promise<T>;
  takeScreenshot(filePath: string): Promise<string>;
  saveDom(filePath: string): Promise<void>;
  delay(ms: number): Promise<void>;
}

export interface MissionResult {
  status: "passed" | "bug";
  candidate?: BugCandidate;
}

export interface MissionDefinition {
  id: string;
  description: string;
  changedFileHints: string[];
  alwaysRun?: boolean;
  run(ctx: MissionContext): Promise<MissionResult>;
}

export interface DuplicateMatch {
  number: number;
  title: string;
  url: string;
  score: number;
  state: string;
  labels: string[];
}

export interface DraftIssue {
  title: string;
  body: string;
  bodyWithVideoPlaceholder: string;
  project: string;
  videoPath?: string;
  screenshotPath?: string;
}

export interface SubmissionResult {
  status: "drafted" | "duplicate" | "submitted" | "blocked";
  reason?: string;
  duplicateMatches?: DuplicateMatch[];
  issueUrl?: string;
}

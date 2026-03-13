import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { AppConfig } from "./types.js";

const DEFAULT_CONFIG: AppConfig = {
  targetRepo: {
    url: "https://github.com/CortexLM/cortex-ide.git",
    ref: "main",
    dir: "./target/cortex-ide",
    installCommand: ["npm", "install"],
    launchCommand: ["npm", "run", "tauri:dev"],
  },
  bountyRepo: {
    owner: "PlatformNetwork",
    repo: "bounty-challenge",
    project: "ide",
    exampleIssueNumber: 27016,
  },
  pollIntervalMinutes: 30,
  artifactsDir: "./artifacts",
  stateFile: "./.state/cortex-bug-bot-state.json",
  runtime: {
    mcpHost: "127.0.0.1",
    mcpPort: 4000,
    startTimeoutMs: 600000,
    missionTimeoutMs: 90000,
    screenRecordingMaxSeconds: 90,
    recordingDisplay: 1,
  },
  github: {
    tokenEnv: "GITHUB_CLASSIC_TOKEN",
    usernameEnv: "GITHUB_USERNAME",
    evidenceRepoEnv: "GITHUB_EVIDENCE_REPO",
    evidenceRepoDefaultName: "cortex-bug-bot-evidence",
    evidenceBranch: "main",
    candidateSearchSize: 15,
    duplicateThreshold: 0.58,
  },
  submission: {
    mode: "github-web",
    headless: false,
    playwrightUserDataDir: "./.state/playwright-github",
    newIssueUrl: "https://github.com/PlatformNetwork/bounty-challenge/issues/new",
  },
};

export async function loadConfig(configPath?: string): Promise<AppConfig> {
  const resolvedPath = path.resolve(configPath ?? "cortex-bug-bot.config.json");
  if (!existsSync(resolvedPath)) {
    return resolvePaths(DEFAULT_CONFIG, process.cwd());
  }

  const raw = await readFile(resolvedPath, "utf8");
  const parsed = JSON.parse(raw) as Partial<AppConfig>;
  const merged = deepMerge(DEFAULT_CONFIG, parsed);
  return resolvePaths(merged, path.dirname(resolvedPath));
}

function resolvePaths(config: AppConfig, baseDir: string): AppConfig {
  return {
    ...config,
    artifactsDir: path.resolve(baseDir, config.artifactsDir),
    stateFile: path.resolve(baseDir, config.stateFile),
    targetRepo: {
      ...config.targetRepo,
      dir: path.resolve(baseDir, config.targetRepo.dir),
    },
    submission: {
      ...config.submission,
      playwrightUserDataDir: path.resolve(baseDir, config.submission.playwrightUserDataDir),
    },
  };
}

function deepMerge<T>(base: T, override: Partial<T>): T {
  if (Array.isArray(base) || Array.isArray(override)) {
    return (override ?? base) as T;
  }

  if (isObject(base) && isObject(override)) {
    const merged: Record<string, unknown> = { ...base as Record<string, unknown> };
    for (const [key, value] of Object.entries(override)) {
      const current = merged[key];
      merged[key] = value == null ? current : deepMerge(current as never, value as never);
    }
    return merged as T;
  }

  return (override ?? base) as T;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

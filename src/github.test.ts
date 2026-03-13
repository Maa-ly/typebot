import test from "node:test";
import assert from "node:assert/strict";
import { GitHubClient } from "./github.js";

test("duplicate threshold treats strong match as duplicate", () => {
  const client = new GitHubClient({
    targetRepo: {
      url: "",
      ref: "main",
      dir: "",
      installCommand: [],
      launchCommand: [],
    },
    bountyRepo: {
      owner: "PlatformNetwork",
      repo: "bounty-challenge",
      project: "ide",
      exampleIssueNumber: 27016,
    },
    pollIntervalMinutes: 30,
    artifactsDir: "",
    stateFile: "",
    runtime: {
      mcpHost: "127.0.0.1",
      mcpPort: 4000,
      startTimeoutMs: 1,
      missionTimeoutMs: 1,
      screenRecordingMaxSeconds: 1,
      recordingDisplay: 1,
    },
    github: {
      tokenEnv: "GITHUB_CLASSIC_TOKEN",
      usernameEnv: "GITHUB_USERNAME",
      evidenceRepoEnv: "GITHUB_EVIDENCE_REPO",
      evidenceRepoDefaultName: "cortex-bug-bot-evidence",
      evidenceBranch: "main",
      candidateSearchSize: 10,
      duplicateThreshold: 0.58,
    },
    submission: {
      mode: "draft",
      headless: false,
      playwrightUserDataDir: "",
      newIssueUrl: "",
    },
  });

  assert.equal(client.isDuplicate([{ number: 1, title: "x", url: "", score: 0.7, state: "open", labels: [] }]), true);
  assert.equal(client.isDuplicate([{ number: 1, title: "x", url: "", score: 0.2, state: "open", labels: [] }]), false);
});

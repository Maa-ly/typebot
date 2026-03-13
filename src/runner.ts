import path from "node:path";
import { writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { loadConfig } from "./config.js";
import { GitHubClient } from "./github.js";
import { buildIssueDraft } from "./issue-format.js";
import { CortexMcpClient } from "./mcp-client.js";
import { MISSIONS, selectMissions } from "./missions.js";
import { CortexMissionPage } from "./page.js";
import { startRecorder } from "./recorder.js";
import { runCommand, spawnLoggedProcess } from "./shell.js";
import { syncTargetRepo, shouldInstallDependencies } from "./sync.js";
import { collectSystemInfo } from "./system-info.js";
import type { AppConfig, BugCandidate, DraftIssue, MissionDefinition, SubmissionResult } from "./types.js";
import { ensureDir, nowStamp, readState, sleep, slugify, writeState } from "./util.js";

export interface RunOptions {
  configPath?: string;
  forceAll?: boolean;
}

export async function runOnce(options: RunOptions = {}): Promise<void> {
  const config = await loadConfig(options.configPath);
  await ensureDir(config.artifactsDir);
  await ensureDir(path.dirname(config.stateFile));

  const state = await readState(config.stateFile);
  const syncResult = await syncTargetRepo(config.targetRepo, state.lastSeenCommit);
  const missions = selectMissions(syncResult.changedFiles, options.forceAll);

  if (!options.forceAll && syncResult.headSha === state.lastSeenCommit) {
    console.log(`No new upstream commit. Current head: ${syncResult.headSha}`);
    return;
  }

  if (missions.length === 0) {
    console.log(`No matching missions for ${syncResult.headSha}`);
    await writeState(config.stateFile, {
      lastSeenCommit: syncResult.headSha,
      lastRunAt: new Date().toISOString(),
    });
    return;
  }

  if (await shouldInstallDependencies(config.targetRepo.dir, syncResult.changedFiles, syncResult.freshClone)) {
    console.log("Installing Cortex IDE dependencies...");
    await runCommand(config.targetRepo.installCommand, config.targetRepo.dir, "npm install");
  }

  const runId = `${nowStamp()}-${syncResult.headSha.slice(0, 7)}`;
  const runDir = path.join(config.artifactsDir, runId);
  await ensureDir(runDir);

  const appLogPath = path.join(runDir, "cortex-dev.log");
  console.log(`Launching Cortex IDE from ${config.targetRepo.dir}`);
  const launchedApp = await spawnLoggedProcess(config.targetRepo.launchCommand, config.targetRepo.dir, appLogPath);
  const mcp = new CortexMcpClient(config.runtime.mcpHost, config.runtime.mcpPort);

  try {
    await mcp.waitForReady(config.runtime.startTimeoutMs);
    const page = new CortexMissionPage(mcp);
    const systemInfo = collectSystemInfo(syncResult.headSha);
    const github = new GitHubClient(config);

    const summaries: unknown[] = [];
    for (const mission of missions) {
      const summary = await runMission(config, github, mission, page, systemInfo, syncResult.headSha, runDir);
      summaries.push(summary);
    }

    await writeFile(path.join(runDir, "summary.json"), JSON.stringify({
      runId,
      headSha: syncResult.headSha,
      changedFiles: syncResult.changedFiles,
      missions: summaries,
    }, null, 2));

    await writeState(config.stateFile, {
      lastSeenCommit: syncResult.headSha,
      lastRunAt: new Date().toISOString(),
    });
  } finally {
    await mcp.close().catch(() => undefined);
    await launchedApp.stop();
  }
}

export async function watchForever(options: RunOptions = {}): Promise<void> {
  const config = await loadConfig(options.configPath);
  while (true) {
    try {
      await runOnce(options);
    } catch (error) {
      console.error(String(error));
    }
    await sleep(config.pollIntervalMinutes * 60 * 1000);
  }
}

async function runMission(
  config: AppConfig,
  github: GitHubClient,
  mission: MissionDefinition,
  page: CortexMissionPage,
  systemInfo: ReturnType<typeof collectSystemInfo>,
  commitSha: string,
  runDir: string,
): Promise<Record<string, unknown>> {
  const missionDir = path.join(runDir, `${slugify(mission.id)}-${slugify(mission.description)}`);
  await ensureDir(missionDir);

  const videoPath = path.join(missionDir, process.platform === "darwin" ? "repro.mov" : "repro.webm");
  const screenshotPath = path.join(missionDir, "final-state.jpg");
  const domPath = path.join(missionDir, "final-dom.html");

  const recorder = await startRecorder(
    videoPath,
    config.runtime.recordingDisplay,
    config.runtime.screenRecordingMaxSeconds,
  );

  let result;
  try {
    result = await mission.run({
      config,
      repoDir: config.targetRepo.dir,
      commitSha,
      artifactDir: missionDir,
      systemInfo,
      page,
    });
  } catch (error) {
    result = {
      status: "bug",
      candidate: {
        missionId: mission.id,
        shortTitle: `${mission.id} crashes before the mission completes`,
        description: `The mission threw before it could finish: ${String(error)}`,
        stepsToReproduce: [
          "Launch Cortex IDE from the latest upstream build.",
          `Run the automated mission \`${mission.id}\`.`,
          "Observe the failure before the mission completes.",
        ],
        expectedBehavior: "The mission should complete and validate the target workflow.",
        actualBehavior: `Mission threw: ${String(error)}`,
        searchHints: [mission.id, String(error)],
        notes: [String(error)],
      } satisfies BugCandidate,
    };
  }

  const recordedVideoPath = await recorder.stop();
  await page.takeScreenshot(screenshotPath).catch(() => undefined);
  await page.saveDom(domPath).catch(() => undefined);

  if (result.status !== "bug" || !result.candidate) {
    return {
      missionId: mission.id,
      status: "passed",
      videoPath: recordedVideoPath,
    };
  }

  const draft = buildIssueDraft(
    result.candidate,
    systemInfo,
    "VIDEO_UPLOAD_REQUIRED",
  );
  draft.videoPath = recordedVideoPath;
  draft.screenshotPath = existsSync(screenshotPath) ? screenshotPath : undefined;

  const duplicateMatches = await github.findPossibleDuplicates(result.candidate);
  const submission = await submitOrDraft(config, duplicateMatches, github, draft, missionDir);

  await writeFile(path.join(missionDir, "issue.md"), draft.bodyWithVideoPlaceholder, "utf8");
  await writeFile(path.join(missionDir, "duplicate-check.json"), JSON.stringify(duplicateMatches, null, 2));
  await writeFile(path.join(missionDir, "submission.json"), JSON.stringify(submission, null, 2));

  return {
    missionId: mission.id,
    status: "bug",
    title: draft.title,
    videoPath: recordedVideoPath,
    issuePath: path.join(missionDir, "issue.md"),
    submission,
  };
}

async function submitOrDraft(
  config: AppConfig,
  duplicateMatches: Awaited<ReturnType<GitHubClient["findPossibleDuplicates"]>>,
  github: GitHubClient,
  draft: DraftIssue,
  missionDir: string,
): Promise<SubmissionResult> {
  if (github.isDuplicate(duplicateMatches)) {
    return {
      status: "duplicate",
      reason: "A likely duplicate already exists in PlatformNetwork/bounty-challenge.",
      duplicateMatches,
    };
  }

  if (!draft.videoPath) {
    return {
      status: "blocked",
      reason: "Video recording was not captured, so the issue was not submitted.",
    };
  }

  if (config.submission.mode === "draft") {
    return {
      status: "drafted",
      reason: "Draft mode is enabled.",
      duplicateMatches,
    };
  }

  if (config.submission.mode === "github-api") {
    return await submitThroughGitHubApi(github, draft, duplicateMatches, missionDir);
  }

  return await submitThroughGitHubWeb(config, draft, duplicateMatches, missionDir);
}

async function submitThroughGitHubApi(
  github: GitHubClient,
  draft: DraftIssue,
  duplicateMatches: Awaited<ReturnType<GitHubClient["findPossibleDuplicates"]>>,
  missionDir: string,
): Promise<SubmissionResult> {
  try {
    const remoteStem = `${new Date().toISOString().slice(0, 10)}/${slugify(draft.title)}`;
    const videoUrl = await github.uploadEvidenceVideo(draft.videoPath!, remoteStem);
    draft.body = draft.body.replace("VIDEO_UPLOAD_REQUIRED", videoUrl);
    draft.bodyWithVideoPlaceholder = draft.body;

    const created = await github.createBountyIssue(draft.title, draft.body);
    await writeFile(path.join(missionDir, "issue-created-response.json"), JSON.stringify(created, null, 2));

    return {
      status: "submitted",
      duplicateMatches,
      issueUrl: created.htmlUrl,
    };
  } catch (error) {
    return {
      status: "blocked",
      reason: `GitHub API submission failed: ${String(error)}`,
      duplicateMatches,
    };
  }
}

async function submitThroughGitHubWeb(
  config: AppConfig,
  draft: DraftIssue,
  duplicateMatches: Awaited<ReturnType<GitHubClient["findPossibleDuplicates"]>>,
  missionDir: string,
): Promise<SubmissionResult> {
  const browserContext = await chromium.launchPersistentContext(config.submission.playwrightUserDataDir, {
    headless: config.submission.headless,
  });

  try {
    const page = await browserContext.newPage();
    await page.goto(config.submission.newIssueUrl, { waitUntil: "domcontentloaded" });

    const titleInput = page.locator("input[name='issue[title]'], input[aria-label*='Title']").first();
    const bodyInput = page.locator("textarea[name='issue[body]'], textarea[aria-label*='Leave a comment'], textarea").first();

    await titleInput.fill(draft.title);
    const placeholder = "VIDEO_PLACEHOLDER_TO_REPLACE";
    const templatedBody = draft.body.replace("VIDEO_UPLOAD_REQUIRED", placeholder);
    await bodyInput.fill(templatedBody);

    const uploadInput = page.locator("input.js-upload-markdown-image-input[type='file'], input[type='file']").first();
    await uploadInput.setInputFiles(draft.videoPath!);
    await page.waitForFunction(
      (needle) => {
        const textarea = document.querySelector("textarea[name='issue[body]'], textarea[aria-label*='Leave a comment'], textarea") as HTMLTextAreaElement | null;
        return Boolean(textarea && textarea.value.includes("github.com/user-attachments/assets/") && textarea.value.includes(String(needle)));
      },
      placeholder,
      { timeout: 120000 },
    );

    const currentBody = await bodyInput.inputValue();
    const attachmentUrl = currentBody
      .split(/\s+/)
      .find((value) => value.includes("github.com/user-attachments/assets/"));

    if (!attachmentUrl) {
      return {
        status: "blocked",
        reason: "GitHub did not insert a user-attachment URL for the uploaded video.",
        duplicateMatches,
      };
    }

    const cleanedBody = currentBody
      .replace(attachmentUrl, "")
      .replace(placeholder, attachmentUrl)
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    draft.body = cleanedBody;
    draft.bodyWithVideoPlaceholder = cleanedBody;
    await bodyInput.fill(cleanedBody);
    await page.screenshot({ path: path.join(missionDir, "github-submit-page.png"), fullPage: true });
    await page.getByRole("button", { name: /submit new issue/i }).click();
    await page.waitForURL(/\/issues\/\d+$/);

    return {
      status: "submitted",
      duplicateMatches,
      issueUrl: page.url(),
    };
  } finally {
    await browserContext.close();
  }
}

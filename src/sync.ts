import { existsSync } from "node:fs";
import { runCommand } from "./shell.js";
import type { SyncResult, TargetRepoConfig } from "./types.js";

export async function syncTargetRepo(target: TargetRepoConfig, previousCommit?: string): Promise<SyncResult> {
  let freshClone = false;
  if (!existsSync(target.dir)) {
    await runCommand(["git", "clone", target.url, target.dir], process.cwd(), "git clone");
    freshClone = true;
  }

  await runCommand(["git", "fetch", "origin"], target.dir, "git fetch");
  await runCommand(["git", "checkout", target.ref], target.dir, "git checkout");
  await runCommand(["git", "pull", "--ff-only", "origin", target.ref], target.dir, "git pull");

  const headSha = (await runCommand(["git", "rev-parse", "HEAD"], target.dir, "git rev-parse")).stdout.trim();

  const changedFiles = await getChangedFiles(target.dir, headSha, previousCommit, freshClone);
  return { headSha, changedFiles, freshClone };
}

export async function shouldInstallDependencies(repoDir: string, changedFiles: string[], freshClone: boolean): Promise<boolean> {
  if (freshClone || !existsSync(`${repoDir}/node_modules`)) {
    return true;
  }

  return changedFiles.some((file) => file === "package.json" || file === "package-lock.json");
}

async function getChangedFiles(
  repoDir: string,
  headSha: string,
  previousCommit: string | undefined,
  freshClone: boolean,
): Promise<string[]> {
  if (freshClone || !previousCommit || previousCommit === headSha) {
    const singleCommit = await runCommand(["git", "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"], repoDir, "git diff-tree");
    return lines(singleCommit.stdout);
  }

  try {
    await runCommand(["git", "merge-base", "--is-ancestor", previousCommit, headSha], repoDir, "git merge-base");
    const diff = await runCommand(["git", "diff", "--name-only", `${previousCommit}..${headSha}`], repoDir, "git diff");
    return lines(diff.stdout);
  } catch {
    const fallback = await runCommand(["git", "diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD"], repoDir, "git diff-tree");
    return lines(fallback.stdout);
  }
}

function lines(input: string): string[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}


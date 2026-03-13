import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { ensureDir, sleep } from "./util.js";

export interface CommandResult {
  stdout: string;
  stderr: string;
  code: number;
}

export interface SpawnedProcess {
  process: ChildProcess;
  stop(): Promise<void>;
}

export async function runCommand(
  command: string[],
  workdir: string,
  label: string,
  env?: NodeJS.ProcessEnv,
): Promise<CommandResult> {
  const [bin, ...args] = command;
  if (!bin) {
    throw new Error(`Missing binary for ${label}`);
  }

  return new Promise<CommandResult>((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd: workdir,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });

    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr, code: code ?? 0 });
        return;
      }
      reject(new Error(`${label} failed with code ${code}\n${stderr || stdout}`));
    });
  });
}

export async function spawnLoggedProcess(
  command: string[],
  workdir: string,
  logPath: string,
  env?: NodeJS.ProcessEnv,
): Promise<SpawnedProcess> {
  const [bin, ...args] = command;
  if (!bin) {
    throw new Error("Missing binary for spawned process");
  }

  await ensureDir(path.dirname(logPath));
  const logStream = createWriteStream(logPath, { flags: "a" });

  const child = spawn(bin, args, {
    cwd: workdir,
    env: { ...process.env, ...env },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stdout?.pipe(logStream);
  child.stderr?.pipe(logStream);

  child.on("error", (error) => {
    logStream.write(`\n[spawn-error] ${String(error)}\n`);
  });

  return {
    process: child,
    async stop() {
      if (child.exitCode != null || child.pid == null) {
        logStream.end();
        return;
      }

      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        try {
          child.kill("SIGTERM");
        } catch {
          // Ignore teardown errors.
        }
      }

      for (let attempt = 0; attempt < 20; attempt += 1) {
        if (child.exitCode != null) {
          logStream.end();
          return;
        }
        await sleep(250);
      }

      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          // Ignore teardown errors.
        }
      }

      logStream.end();
    },
  };
}


import { existsSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import { sleep } from "./util.js";

export interface RecorderHandle {
  outputPath?: string;
  stop(): Promise<string | undefined>;
}

export async function startRecorder(outputPath: string, display: number, maxSeconds: number): Promise<RecorderHandle> {
  if (process.platform === "darwin") {
    return startMacRecorder(outputPath, display, maxSeconds);
  }

  return {
    outputPath: undefined,
    async stop() {
      return undefined;
    },
  };
}

function startMacRecorder(outputPath: string, display: number, maxSeconds: number): RecorderHandle {
  const child = spawn("screencapture", [
    `-D${display}`,
    "-v",
    "-k",
    "-x",
    `-V${maxSeconds}`,
    outputPath,
  ], {
    stdio: ["ignore", "ignore", "ignore"],
  });

  return {
    outputPath,
    async stop() {
      await stopMacRecorder(child);
      return existsSync(outputPath) ? outputPath : undefined;
    },
  };
}

async function stopMacRecorder(child: ChildProcess): Promise<void> {
  if (child.exitCode != null) {
    return;
  }

  child.kill("SIGINT");
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (child.exitCode != null) {
      return;
    }
    await sleep(250);
  }

  try {
    child.kill("SIGTERM");
  } catch {
    // Ignore recorder teardown errors.
  }
}


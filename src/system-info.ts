import os from "node:os";
import type { SystemInfo } from "./types.js";

export function collectSystemInfo(commitSha: string): SystemInfo {
  const cpu = os.cpus()[0]?.model ?? "Unknown CPU";
  const ramGb = Math.round((os.totalmem() / 1024 / 1024 / 1024) * 10) / 10;
  return {
    os: `${os.platform()} ${os.release()}`,
    cpu,
    ramGb,
    commitSha,
  };
}


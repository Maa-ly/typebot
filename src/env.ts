import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

export async function loadLocalEnv(baseDir = process.cwd()): Promise<void> {
  for (const relativePath of [".env", ".env.local"]) {
    const filePath = path.resolve(baseDir, relativePath);
    if (!existsSync(filePath)) {
      continue;
    }

    const raw = await readFile(filePath, "utf8");
    const parsed = parseEnvFile(raw);
    for (const [key, value] of Object.entries(parsed)) {
      if (process.env[key] == null) {
        process.env[key] = value;
      }
    }
  }
}

function parseEnvFile(raw: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const exportPrefix = trimmed.startsWith("export ") ? trimmed.slice(7) : trimmed;
    const separatorIndex = exportPrefix.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }

    const key = exportPrefix.slice(0, separatorIndex).trim();
    let value = exportPrefix.slice(separatorIndex + 1).trim();

    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      const hashIndex = value.indexOf(" #");
      if (hashIndex >= 0) {
        value = value.slice(0, hashIndex).trim();
      }
    }

    values[key] = value;
  }
  return values;
}


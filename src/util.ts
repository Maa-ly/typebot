import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { BotState } from "./types.js";

export async function ensureDir(dirPath: string): Promise<void> {
  await mkdir(dirPath, { recursive: true });
}

export async function readState(filePath: string): Promise<BotState> {
  if (!existsSync(filePath)) {
    return {};
  }

  const raw = await readFile(filePath, "utf8");
  return JSON.parse(raw) as BotState;
}

export async function writeState(filePath: string, state: BotState): Promise<void> {
  await ensureDir(path.dirname(filePath));
  await writeFile(filePath, JSON.stringify(state, null, 2));
}

export function nowStamp(): string {
  return new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 80);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function pickTopTokens(text: string, limit: number): string[] {
  const stopWords = new Set([
    "alpha",
    "actual",
    "after",
    "before",
    "behavior",
    "button",
    "click",
    "cortex",
    "dialog",
    "does",
    "expected",
    "from",
    "github",
    "ide",
    "issue",
    "open",
    "report",
    "screen",
    "should",
    "that",
    "the",
    "this",
    "when",
    "with",
  ]);

  const counts = new Map<string, number>();
  for (const token of tokenize(text)) {
    if (token.length < 4 || stopWords.has(token)) {
      continue;
    }
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([token]) => token);
}

export function similarityScore(left: string, right: string): number {
  const leftTokens = new Set(tokenize(left));
  const rightTokens = new Set(tokenize(right));
  if (leftTokens.size === 0 || rightTokens.size === 0) {
    return 0;
  }

  let overlap = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      overlap += 1;
    }
  }

  return overlap / new Set([...leftTokens, ...rightTokens]).size;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}


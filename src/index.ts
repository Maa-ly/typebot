import { loadLocalEnv } from "./env.js";
import { runOnce, watchForever } from "./runner.js";

async function main(): Promise<void> {
  await loadLocalEnv();
  const [, , command = "once", ...args] = process.argv;
  const forceAll = args.includes("--all");
  const configIndex = args.findIndex((arg) => arg === "--config");
  const configPath = configIndex >= 0 ? args[configIndex + 1] : undefined;

  if (command === "watch") {
    await watchForever({ configPath, forceAll });
    return;
  }

  await runOnce({ configPath, forceAll });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});

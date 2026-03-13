import type { MissionDefinition, MissionResult } from "./types.js";

export const MISSIONS: MissionDefinition[] = [
  {
    id: "startup-runtime-errors",
    description: "Detect unhandled startup errors on a clean welcome screen",
    changedFileHints: [],
    alwaysRun: true,
    async run(ctx): Promise<MissionResult> {
      await ctx.page.focusMainWindow();
      await ctx.page.resetToWelcome();
      await ctx.page.ensureErrorHooks();
      await ctx.page.clearErrors();
      await ctx.page.delay(4000);

      const errors = await ctx.page.getErrors();
      if (errors.length === 0) {
        return { status: "passed" };
      }

      const excerpt = errors.slice(0, 3).map((error) => `${error.type}: ${error.message}`).join(" | ");
      return {
        status: "bug",
        candidate: {
          missionId: "startup-runtime-errors",
          shortTitle: "Cortex IDE emits unhandled runtime errors on startup",
          description: `Opening Cortex IDE on a clean welcome screen triggers runtime errors before any user workflow starts. Captured errors: ${excerpt}`,
          stepsToReproduce: [
            "Launch Cortex IDE from the latest upstream source build.",
            "Wait on the welcome screen for a few seconds without interacting.",
            "Observe the startup state and captured runtime errors.",
          ],
          expectedBehavior: "The app should reach the welcome screen without unhandled errors or console failures.",
          actualBehavior: `Unhandled browser/runtime errors appear during startup: ${excerpt}`,
          searchHints: ["startup runtime errors", excerpt],
          notes: errors.map((error) => `${error.at} ${error.type}: ${error.message}`),
        },
      };
    },
  },
  {
    id: "welcome-clone-dialog",
    description: "Verify the welcome page clone action opens the clone dialog",
    changedFileHints: [
      "Welcome.tsx",
      "CloneRepositoryDialog.tsx",
      "ViewNavigationHandlers.tsx",
      "MenuBar.tsx",
      "Session.tsx",
    ],
    async run(ctx): Promise<MissionResult> {
      await ctx.page.focusMainWindow();
      await ctx.page.resetToWelcome();
      await ctx.page.ensureErrorHooks();
      await ctx.page.clearErrors();
      await ctx.page.clickByText("Clone Git Repository");

      let failed = false;
      try {
        await ctx.page.waitForText("Clone Repository", 10000);
      } catch {
        failed = true;
      }

      const errors = await ctx.page.getErrors();
      if (!failed && errors.length === 0) {
        return { status: "passed" };
      }

      const actualBehavior = failed
        ? "Clicking the welcome-screen clone action did not produce the Clone Repository dialog."
        : `The clone flow surfaced runtime errors: ${errors[0]?.message ?? "unknown error"}`;

      return {
        status: "bug",
        candidate: {
          missionId: "welcome-clone-dialog",
          shortTitle: "Welcome-screen Clone Git Repository action fails to open the clone dialog",
          description: "The primary clone entry point on the welcome screen does not complete the expected clone workflow reliably.",
          stepsToReproduce: [
            "Launch Cortex IDE on a clean welcome screen.",
            "Click the `Clone Git Repository` action.",
            "Observe whether the `Clone Repository` dialog opens and remains interactive.",
          ],
          expectedBehavior: "The Clone Repository dialog should open immediately and stay usable.",
          actualBehavior,
          searchHints: ["Clone Repository welcome screen", actualBehavior],
          notes: errors.map((error) => `${error.at} ${error.type}: ${error.message}`),
        },
      };
    },
  },
  {
    id: "feedback-github-target",
    description: "Check the Feedback dialog's Open on GitHub target repository",
    changedFileHints: [
      "FeedbackDialog.tsx",
      "IssueReporterProvider.ts",
      "ErrorBoundary.tsx",
      "MenuBar.tsx",
    ],
    async run(ctx): Promise<MissionResult> {
      await ctx.page.focusMainWindow();
      await ctx.page.resetToWelcome();
      await ctx.page.ensureErrorHooks();
      await ctx.page.clearErrors();

      await ctx.page.runJs(`
        window.__BUG_BOT_LAST_BROWSER_URL = null;
        const internals = window.__TAURI_INTERNALS__;
        if (internals && typeof internals.invoke === "function" && !internals.__BUG_BOT_OPEN_PATCHED) {
          const originalInvoke = internals.invoke.bind(internals);
          internals.invoke = async (cmd, args, options) => {
            if (cmd === "open_in_browser") {
              window.__BUG_BOT_LAST_BROWSER_URL = args?.url ?? null;
              return null;
            }
            return await originalInvoke(cmd, args, options);
          };
          internals.__BUG_BOT_OPEN_PATCHED = true;
        }

        window.dispatchEvent(new CustomEvent("feedback:open", { detail: { type: "bug" } }));
        return true;
      `);

      await ctx.page.waitForText("Send Feedback", 10000);
      await ctx.page.fillByLabel("Title", "Bug bot route check");
      await ctx.page.fillByLabel("Description", "Verifying the bug-report GitHub target.");
      await ctx.page.runJs(`
        const button = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Open on GitHub"));
        if (!button) {
          throw new Error("Open on GitHub button not found");
        }
        button.click();
        return true;
      `);
      await ctx.page.delay(1000);

      const openedUrl = await ctx.page.runJs<string | null>(`
        return window.__BUG_BOT_LAST_BROWSER_URL ?? null;
      `);

      if (openedUrl && openedUrl.includes("github.com/CortexLM/cortex-ide")) {
        return { status: "passed" };
      }

      const actualBehavior = openedUrl
        ? `The feedback flow opens ${openedUrl} instead of the CortexLM/cortex-ide issue route.`
        : "The feedback flow did not expose a valid GitHub issue URL when `Open on GitHub` was triggered.";

      return {
        status: "bug",
        candidate: {
          missionId: "feedback-github-target",
          shortTitle: "Feedback dialog Open on GitHub targets the wrong repository",
          description: "The Feedback dialog generates a GitHub issue URL that does not point at the CortexLM/cortex-ide repository.",
          stepsToReproduce: [
            "Launch Cortex IDE.",
            "Open the Send Feedback dialog in bug-report mode.",
            "Enter a title and description.",
            "Trigger the `Open on GitHub` action.",
            "Observe the repository in the generated GitHub URL.",
          ],
          expectedBehavior: "The feedback flow should open a Cortex IDE issue URL under `https://github.com/CortexLM/cortex-ide`.",
          actualBehavior,
          searchHints: ["FeedbackDialog wrong repository", openedUrl ?? "missing GitHub URL"],
          notes: openedUrl ? [`Opened URL: ${openedUrl}`] : ["No GitHub URL captured from open_in_browser"],
        },
      };
    },
  },
];

export function selectMissions(changedFiles: string[], forceAll = false): MissionDefinition[] {
  if (forceAll || changedFiles.length === 0) {
    return MISSIONS;
  }

  const selected = MISSIONS.filter((mission) =>
    mission.alwaysRun ||
    mission.changedFileHints.some((hint) => changedFiles.some((file) => file.includes(hint))),
  );

  return selected.length > 0 ? selected : MISSIONS.filter((mission) => mission.alwaysRun);
}


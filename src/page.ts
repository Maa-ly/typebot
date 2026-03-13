import { writeFile } from "node:fs/promises";
import type { BrowserErrorRecord, MissionPage } from "./types.js";
import { CortexMcpClient } from "./mcp-client.js";
import { sleep } from "./util.js";

export class CortexMissionPage implements MissionPage {
  private readonly mcp: CortexMcpClient;

  constructor(mcp: CortexMcpClient) {
    this.mcp = mcp;
  }

  async focusMainWindow(): Promise<void> {
    await this.mcp.send("manageWindow", { operation: "show", windowLabel: "main" });
    await this.mcp.send("manageWindow", { operation: "focus", windowLabel: "main" });
    await this.mcp.send("manageWindow", { operation: "center", windowLabel: "main" });
  }

  async resetToWelcome(): Promise<void> {
    await this.runJs(`
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("cortex_current_project")) {
          localStorage.removeItem(key);
        }
      }
      sessionStorage.clear();
      history.pushState({}, "", "/welcome");
      window.dispatchEvent(new PopStateEvent("popstate"));
      return true;
    `);
    await this.waitForText("Welcome to Cortex", 15000);
  }

  async ensureErrorHooks(): Promise<void> {
    await this.runJs(`
      if (!window.__BUG_BOT) {
        const store = { errors: [] };
        const push = (type, message) => {
          store.errors.push({
            type,
            message: String(message ?? ""),
            at: new Date().toISOString(),
          });
        };

        window.addEventListener("error", (event) => {
          push("error", event.message || event.error || "Unknown window error");
        });
        window.addEventListener("unhandledrejection", (event) => {
          push("unhandledrejection", event.reason || "Unhandled rejection");
        });

        const originalError = console.error.bind(console);
        console.error = (...args) => {
          push("console.error", args.map((item) => {
            if (item instanceof Error) {
              return item.stack || item.message;
            }
            return typeof item === "string" ? item : JSON.stringify(item);
          }).join(" "));
          return originalError(...args);
        };

        window.__BUG_BOT = store;
      }

      return true;
    `);
  }

  async clearErrors(): Promise<void> {
    await this.runJs(`
      if (window.__BUG_BOT) {
        window.__BUG_BOT.errors = [];
      }
      return true;
    `);
  }

  async getErrors(): Promise<BrowserErrorRecord[]> {
    return await this.runJs<BrowserErrorRecord[]>(`
      return window.__BUG_BOT?.errors ?? [];
    `);
  }

  async waitForText(text: string, timeoutMs = 10000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = await this.runJs<boolean>(`
        const bodyText = document.body?.innerText ?? "";
        return bodyText.includes(${JSON.stringify(text)});
      `);

      if (found) {
        return;
      }

      await sleep(300);
    }

    throw new Error(`Timed out waiting for text: ${text}`);
  }

  async clickByText(text: string): Promise<void> {
    const result = await this.runJs<{ clicked: boolean }>(`
      const targetText = ${JSON.stringify(text)};
      const nodes = [...document.querySelectorAll("button, a, [role='button'], div, span")];
      const isVisible = (element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
      };
      const match = nodes.find((element) => isVisible(element) && element.textContent?.trim() === targetText);
      if (!match) {
        return { clicked: false };
      }
      match.scrollIntoView({ block: "center", inline: "center" });
      if (typeof match.click === "function") {
        match.click();
      } else {
        match.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
      }
      return { clicked: true };
    `);

    if (!result.clicked) {
      throw new Error(`Could not find clickable text: ${text}`);
    }
  }

  async fillByLabel(labelText: string, value: string): Promise<void> {
    const result = await this.runJs<{ filled: boolean; reason?: string }>(`
      const labelNeedle = ${JSON.stringify(labelText)}.toLowerCase();
      const labels = [...document.querySelectorAll("label")];
      const label = labels.find((element) => element.textContent?.toLowerCase().includes(labelNeedle));
      if (!label) {
        return { filled: false, reason: "label not found" };
      }

      let input = null;
      const htmlFor = label.getAttribute("for");
      if (htmlFor) {
        input = document.getElementById(htmlFor);
      }
      if (!input) {
        input = label.querySelector("input, textarea");
      }
      if (!input) {
        input = label.parentElement?.querySelector("input, textarea");
      }
      if (!input) {
        return { filled: false, reason: "input not found" };
      }

      input.focus();
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return { filled: true };
    `);

    if (!result.filled) {
      throw new Error(`Could not fill ${labelText}: ${result.reason}`);
    }
  }

  async runJs<T>(script: string): Promise<T> {
    return await this.mcp.send<T>("executeJs", { windowLabel: "main", script });
  }

  async takeScreenshot(filePath: string): Promise<string> {
    const screenshot = await this.mcp.takeScreenshot(82);
    await writeFile(filePath, Buffer.from(screenshot.data, "base64"));
    return filePath;
  }

  async saveDom(filePath: string): Promise<void> {
    const dom = await this.mcp.send<string>("getDom", { windowLabel: "main" });
    await writeFile(filePath, dom, "utf8");
  }

  async delay(ms: number): Promise<void> {
    await sleep(ms);
  }
}

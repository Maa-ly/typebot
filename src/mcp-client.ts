import net from "node:net";
import { sleep } from "./util.js";

interface SocketResponse {
  id?: number;
  success: boolean;
  data?: unknown;
  error?: string;
}

interface PendingRequest {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  timeoutId: NodeJS.Timeout;
}

const COMMAND_TIMEOUTS: Record<string, number> = {
  takeScreenshot: 60000,
  getDom: 60000,
  executeJs: 60000,
  default: 30000,
};

export class CortexMcpClient {
  private readonly host: string;
  private readonly port: number;
  private socket: net.Socket | null = null;
  private buffer = "";
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();

  constructor(host: string, port: number) {
    this.host = host;
    this.port = port;
  }

  async connect(): Promise<void> {
    if (this.socket) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const socket = new net.Socket();
      socket.setTimeout(60000);
      socket.on("data", (chunk) => this.handleData(String(chunk)));
      socket.on("error", reject);
      socket.on("close", () => {
        for (const [id, pending] of this.pending.entries()) {
          clearTimeout(pending.timeoutId);
          pending.reject(new Error(`Socket closed while waiting for request ${id}`));
          this.pending.delete(id);
        }
        this.socket = null;
      });
      socket.connect(this.port, this.host, () => {
        this.socket = socket;
        resolve();
      });
    });
  }

  async close(): Promise<void> {
    const socket = this.socket;
    if (!socket) {
      return;
    }
    await new Promise<void>((resolve) => {
      this.socket = null;
      socket.end(() => resolve());
      socket.destroy();
    });
  }

  async waitForReady(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let lastError: unknown;

    while (Date.now() < deadline) {
      try {
        await this.connect();
        await this.send("ping");
        return;
      } catch (error) {
        lastError = error;
        await sleep(1000);
      }
    }

    throw new Error(`Timed out waiting for Cortex MCP socket on ${this.host}:${this.port}: ${String(lastError)}`);
  }

  async send<T>(command: string, payload: Record<string, unknown> = {}): Promise<T> {
    if (!this.socket) {
      await this.connect();
    }

    const socket = this.socket;
    if (!socket) {
      throw new Error("Socket is not connected");
    }

    const id = this.nextId++;
    const timeoutMs = COMMAND_TIMEOUTS[command] ?? COMMAND_TIMEOUTS.default;

    return await new Promise<T>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Command ${command} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timeoutId });
      socket.write(`${JSON.stringify({ id, command, payload })}\n`, (error) => {
        if (!error) {
          return;
        }

        clearTimeout(timeoutId);
        this.pending.delete(id);
        reject(error);
      });
    });
  }

  async takeScreenshot(quality = 80): Promise<{ data: string; width: number; height: number }> {
    return await this.send("takeScreenshot", { quality });
  }

  private handleData(chunk: string): void {
    this.buffer += chunk;
    let newlineIndex = this.buffer.indexOf("\n");

    while (newlineIndex !== -1) {
      const raw = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (raw) {
        this.handleMessage(raw);
      }
      newlineIndex = this.buffer.indexOf("\n");
    }
  }

  private handleMessage(raw: string): void {
    let parsed: SocketResponse;
    try {
      parsed = JSON.parse(raw) as SocketResponse;
    } catch (error) {
      const firstPending = this.pending.keys().next();
      if (!firstPending.done) {
        const request = this.pending.get(firstPending.value);
        if (request) {
          clearTimeout(request.timeoutId);
          request.reject(new Error(`Failed to parse MCP response: ${String(error)}`));
          this.pending.delete(firstPending.value);
        }
      }
      return;
    }

    const responseId = parsed.id;
    if (responseId == null) {
      return;
    }

    const request = this.pending.get(responseId);
    if (!request) {
      return;
    }

    clearTimeout(request.timeoutId);
    this.pending.delete(responseId);

    if (!parsed.success) {
      request.reject(new Error(parsed.error ?? "Unknown MCP error"));
      return;
    }

    request.resolve(parsed.data);
  }
}

import { readFile } from "node:fs/promises";
import type { AppConfig, BugCandidate, DraftIssue, DuplicateMatch } from "./types.js";
import { pickTopTokens, similarityScore } from "./util.js";

interface SearchIssueItem {
  number: number;
  title: string;
  html_url: string;
  state: string;
  body?: string;
  labels?: Array<{ name: string }>;
}

interface SearchResponse {
  items: SearchIssueItem[];
}

interface GitHubIssueResponse {
  number: number;
  html_url: string;
}

interface GitHubRepoResponse {
  full_name: string;
  html_url: string;
  default_branch: string;
}

interface GitHubContentResponse {
  sha: string;
}

interface GitHubApiError {
  message?: string;
}

class GitHubRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class GitHubClient {
  private readonly config: AppConfig;

  constructor(config: AppConfig) {
    this.config = config;
  }

  async findPossibleDuplicates(candidate: BugCandidate | DraftIssue): Promise<DuplicateMatch[]> {
    const title = "title" in candidate ? candidate.title : candidate.shortTitle;
    const query = this.buildSearchQuery(title, "searchHints" in candidate ? candidate.searchHints : []);
    const url = new URL("https://api.github.com/search/issues");
    url.searchParams.set("q", query);
    url.searchParams.set("per_page", String(this.config.github.candidateSearchSize));

    const response = await fetch(url, {
      headers: this.buildHeaders(),
    });

    if (!response.ok) {
      throw new Error(`GitHub search failed: ${response.status} ${response.statusText}`);
    }

    const payload = await response.json() as SearchResponse;
    const candidateText = title + "\n" + ("body" in candidate ? candidate.body : candidate.description);

    return payload.items
      .map((item) => ({
        number: item.number,
        title: item.title,
        url: item.html_url,
        score: rankSimilarity(title, item.title, candidateText, `${item.title}\n${item.body ?? ""}`),
        state: item.state,
        labels: item.labels?.map((label) => label.name) ?? [],
      }))
      .sort((left, right) => right.score - left.score);
  }

  isDuplicate(matches: DuplicateMatch[]): boolean {
    return (matches[0]?.score ?? 0) >= this.config.github.duplicateThreshold;
  }

  async uploadEvidenceVideo(localPath: string, remoteStem: string): Promise<string> {
    const repo = await this.ensureEvidenceRepo();
    const remotePath = `${remoteStem}/${basename(localPath)}`;
    const encodedPath = encodePath(remotePath);
    const current = await this.getOptionalJson<GitHubContentResponse>(
      `/repos/${repo.owner}/${repo.repo}/contents/${encodedPath}?ref=${encodeURIComponent(repo.branch)}`,
      true,
    );

    const content = await readFile(localPath);
    await this.requestJson(
      `/repos/${repo.owner}/${repo.repo}/contents/${encodedPath}`,
      {
        method: "PUT",
        authRequired: true,
        body: {
          message: `Add evidence video for ${remoteStem}`,
          branch: repo.branch,
          content: content.toString("base64"),
          sha: current?.sha,
        },
      },
    );

    return `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${repo.branch}/${encodePath(remotePath)}`;
  }

  async createBountyIssue(title: string, body: string): Promise<{ number: number; htmlUrl: string }> {
    const created = await this.requestJson<GitHubIssueResponse>(
      `/repos/${this.config.bountyRepo.owner}/${this.config.bountyRepo.repo}/issues`,
      {
        method: "POST",
        authRequired: true,
        body: { title, body },
      },
    );

    return {
      number: created.number,
      htmlUrl: created.html_url,
    };
  }

  private buildHeaders(): HeadersInit {
    const token = this.getToken();
    const headers: Record<string, string> = {
      "Accept": "application/vnd.github+json",
      "User-Agent": "cortex-bug-bot",
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  private buildSearchQuery(title: string, searchHints: string[]): string {
    const tokens = pickTopTokens([title, ...searchHints].join(" "), 6);
    const repo = `${this.config.bountyRepo.owner}/${this.config.bountyRepo.repo}`;
    const parts = [`repo:${repo}`, "is:issue", this.config.bountyRepo.project];
    parts.push(...tokens);
    return parts.join(" ");
  }

  private getToken(required = false): string | undefined {
    const token = process.env[this.config.github.tokenEnv];
    if (required && !token) {
      throw new Error(`Missing GitHub classic token in env var ${this.config.github.tokenEnv}`);
    }
    return token;
  }

  private getUsername(required = false): string | undefined {
    const username = process.env[this.config.github.usernameEnv];
    if (required && !username) {
      throw new Error(`Missing GitHub username in env var ${this.config.github.usernameEnv}`);
    }
    return username;
  }

  private getEvidenceRepoFullName(): string {
    const fromEnv = process.env[this.config.github.evidenceRepoEnv];
    if (fromEnv) {
      return fromEnv;
    }

    const username = this.getUsername(true)!;
    return `${username}/${this.config.github.evidenceRepoDefaultName}`;
  }

  private async ensureEvidenceRepo(): Promise<{ owner: string; repo: string; branch: string }> {
    const fullName = this.getEvidenceRepoFullName();
    const [owner, repo] = parseRepoFullName(fullName);
    const existing = await this.getOptionalJson<GitHubRepoResponse>(`/repos/${owner}/${repo}`, true);
    if (existing) {
      return {
        owner,
        repo,
        branch: existing.default_branch || this.config.github.evidenceBranch,
      };
    }

    const username = this.getUsername(true)!;
    if (owner !== username) {
      throw new Error(`Evidence repo ${fullName} does not exist, and auto-create only works for the authenticated user ${username}`);
    }

    const created = await this.requestJson<GitHubRepoResponse>("/user/repos", {
      method: "POST",
      authRequired: true,
      body: {
        name: repo,
        private: false,
        auto_init: true,
        description: "Public evidence uploads for Cortex bug bot issue reports",
      },
    });

    return {
      owner,
      repo,
      branch: created.default_branch || this.config.github.evidenceBranch,
    };
  }

  private async requestJson<T>(
    pathname: string,
    options: {
      method?: string;
      authRequired?: boolean;
      body?: unknown;
    } = {},
  ): Promise<T> {
    const token = this.getToken(options.authRequired);
    const response = await fetch(`https://api.github.com${pathname}`, {
      method: options.method ?? "GET",
      headers: {
        ...this.buildHeaders(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => null) as GitHubApiError | null;
      const message = payload?.message ?? `${response.status} ${response.statusText}`;
      throw new GitHubRequestError(response.status, message);
    }

    return await response.json() as T;
  }

  private async getOptionalJson<T>(pathname: string, authRequired = false): Promise<T | null> {
    try {
      return await this.requestJson<T>(pathname, { authRequired });
    } catch (error) {
      if (error instanceof GitHubRequestError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }
}

function rankSimilarity(candidateTitle: string, issueTitle: string, candidateBody: string, issueBody: string): number {
  const titleScore = similarityScore(stripPrefix(candidateTitle), stripPrefix(issueTitle));
  const bodyScore = similarityScore(candidateBody, issueBody);
  return (titleScore * 0.7) + (bodyScore * 0.3);
}

function stripPrefix(title: string): string {
  return title.replace(/^\[bug\]\s*\[alpha\]\s*/i, "");
}

function parseRepoFullName(fullName: string): [string, string] {
  const [owner, repo] = fullName.split("/", 2);
  if (!owner || !repo) {
    throw new Error(`Invalid GitHub repo name: ${fullName}`);
  }
  return [owner, repo];
}

function basename(filePath: string): string {
  return filePath.split("/").pop()?.split("\\").pop() ?? filePath;
}

function encodePath(filePath: string): string {
  return filePath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

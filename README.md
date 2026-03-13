# Cortex Bug Bot

`cortex-bug-bot` is a change-aware desktop regression runner for [Cortex IDE](https://github.com/CortexLM/cortex-ide). It continuously syncs the upstream repository, launches the real Tauri app, drives GUI missions through Cortex's TCP MCP bridge, records a reproduction video, checks [PlatformNetwork/bounty-challenge](https://github.com/PlatformNetwork/bounty-challenge/issues) for duplicates, and submits the actual issue through GitHub's web issue composer in the same shape as [issue #27016](https://github.com/PlatformNetwork/bounty-challenge/issues/27016).

## What it does

- Pulls the latest `CortexLM/cortex-ide` changes.
- Runs only the GUI missions relevant to changed files, plus a small startup smoke check.
- Records a screen video while a mission reproduces the issue.
- Searches the bounty repo before submission and skips likely duplicates.
- Writes a submission-ready Markdown artifact in the accepted format.
- By default, creates the actual bug issue through GitHub's native web issue composer in `PlatformNetwork/bounty-challenge/issues`.
- Optionally supports an API/evidence-repo fallback mode.

## What it does not guarantee

- It cannot guarantee endless unique bug discovery. Novel bugs depend on real regressions and on mission coverage.
- GitHub issue creation through the REST API does not support attaching the required issue video. For that reason, the default submission path uses browser automation instead of `gh issue create`.
- The first end-to-end run still depends on a cold Tauri/Rust build, which can take a while.

## Prerequisites

- Node.js `>= 24`
- Rust/Cargo for building Cortex IDE
- A desktop environment that can launch the Cortex GUI
- macOS: `screencapture` is used for `.mov` evidence
- Linux/Windows: provide `ffmpeg` or extend `src/recorder.ts`

## Setup

```bash
cp cortex-bug-bot.config.example.json cortex-bug-bot.config.json
cp .env.example .env
npm install
npx playwright install chromium
```

Then run the bot once and log into GitHub in the Playwright Chromium window when it opens.

## Usage

Run one pass:

```bash
npm run once
```

Watch for new upstream commits and loop forever:

```bash
npm run watch
```

Force every mission on the current commit:

```bash
npm run once -- --all
```

## Outputs

Each run writes an artifact folder under `artifacts/` with:

- `summary.json`
- `issue.md` for any non-duplicate bug candidate
- `repro.mov` on macOS or `repro.webm` elsewhere
- `final-state.jpg`
- `final-dom.html`
- `duplicate-check.json`
- `submission.json`

## Default missions

- `startup-runtime-errors`: flags unhandled startup errors.
- `welcome-clone-dialog`: verifies the welcome-screen clone flow opens a clone dialog instead of crashing.
- `feedback-github-target`: checks that the Feedback dialog's GitHub route points to `CortexLM/cortex-ide`.

## GitHub auto-submission

The default submission mode is `github-web`. That mode:

- opens the real GitHub new-issue page for `PlatformNetwork/bounty-challenge`
- uploads the reproduction video inline in the issue composer
- waits for GitHub to generate the same kind of attachment URL shown in your example issue
- submits the issue from the logged-in GitHub account in the Playwright profile

Optional env vars:

```bash
GITHUB_CLASSIC_TOKEN=ghp_your_classic_token_here
```

`GITHUB_CLASSIC_TOKEN` is optional and is only used for GitHub API calls such as duplicate search. It is not required for the inline issue submission itself.

First-time setup:

1. Run `npm run once -- --all`
2. When Chromium opens, log into GitHub
3. Keep that Playwright profile so future runs can submit automatically

If you want the API/evidence-repo fallback instead, set this in `cortex-bug-bot.config.json`:

```json
{
  "submission": {
    "mode": "github-api"
  }
}
```

On the first run, log into GitHub in the Playwright browser profile. After that, the bot can reuse the same profile to upload the recorded video, wait for GitHub to insert the user-attachment URL, replace the placeholder in the body, and submit the issue.
# typebot

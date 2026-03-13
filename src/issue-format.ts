import type { BugCandidate, DraftIssue, SystemInfo } from "./types.js";

export function buildIssueDraft(candidate: BugCandidate, systemInfo: SystemInfo, videoReference: string): DraftIssue {
  const title = candidate.shortTitle.startsWith("[BUG] [alpha]")
    ? candidate.shortTitle
    : `[BUG] [alpha] ${candidate.shortTitle}`;

  const systemInfoLines = [
    `OS: ${systemInfo.os}`,
    `CPU: ${systemInfo.cpu}`,
    `RAM: ${systemInfo.ramGb} GB`,
  ];

  const body = [
    "### Project",
    "",
    "ide",
    "",
    "### Description",
    "",
    candidate.description,
    "",
    "### Steps to Reproduce",
    "",
    ...candidate.stepsToReproduce.map((step, index) => `${index + 1}. ${step}`),
    "",
    "### Expected Behavior",
    "",
    candidate.expectedBehavior,
    "",
    "### Actual Behavior",
    "",
    candidate.actualBehavior,
    "",
    "### Screenshots",
    "",
    videoReference,
    "",
    "### System Information",
    "",
    ...systemInfoLines,
  ].join("\n");

  return {
    title,
    body,
    bodyWithVideoPlaceholder: body,
    project: "ide",
  };
}


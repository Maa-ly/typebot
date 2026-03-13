import test from "node:test";
import assert from "node:assert/strict";
import { buildIssueDraft } from "./issue-format.js";

test("buildIssueDraft uses the accepted section order", () => {
  const draft = buildIssueDraft({
    missionId: "x",
    shortTitle: "Clone dialog fails",
    description: "desc",
    stepsToReproduce: ["one", "two"],
    expectedBehavior: "expected",
    actualBehavior: "actual",
    searchHints: [],
    notes: [],
  }, {
    os: "macOS",
    cpu: "CPU",
    ramGb: 32,
    commitSha: "abc123",
  }, "video.webm");

  assert.ok(draft.title.startsWith("[BUG] [alpha]"));
  assert.match(draft.body, /### Project\n\nide\n\n### Description\n\ndesc\n\n### Steps to Reproduce/);
  assert.match(draft.body, /### Screenshots\n\nvideo\.webm\n\n### System Information/);
});


import assert from "node:assert/strict";
import test from "node:test";
import { PROMPTS } from "./questions.ts";
import { coverage, scorePrompt } from "./rubric.ts";

test("a placed answer lights only the mechanisms it names", () => {
  const prompt = PROMPTS[0];
  const score = scorePrompt(prompt, [
    {
      id: "u1",
      promptId: prompt.id,
      chamber: "ingress",
      text: "Count by api key in redis with a token bucket.",
      at: 1,
    },
  ]);
  assert.deepEqual(score.hit.sort(), ["identity", "storage", "window"]);
  assert.equal(score.byChamber.ingress, 1);
  assert.ok(score.missed.includes("burst"));
});

test("coverage is the share of named mechanisms", () => {
  const scores = PROMPTS.map((prompt) => scorePrompt(prompt, []));
  assert.equal(coverage(scores), 0);
});

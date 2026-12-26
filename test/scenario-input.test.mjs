import assert from "node:assert/strict";
import test from "node:test";
import { scenario } from "../data/scenario.mjs";
import { validateScenario } from "../src/scenario-input.mjs";

test("external JSON accepts the portable demo schema", () => {
  const portable = JSON.parse(JSON.stringify(scenario));
  assert.equal(validateScenario(portable, { benchmark: true }), portable);
});

test("external JSON permits unlabelled audits but requires expected labels for benchmarking", () => {
  const portable = structuredClone(scenario);
  delete portable.cases[0].expected;
  assert.doesNotThrow(() => validateScenario(portable));
  assert.throws(() => validateScenario(portable, { benchmark: true }), /cases\[0\]\.expected/);
});

test("external JSON rejects duplicate records and malformed source sections", () => {
  const bad = structuredClone(scenario);
  bad.baseline.documents.push(bad.baseline.documents[0]);
  assert.throws(() => validateScenario(bad), /unique identifier/);
  bad.baseline.documents.pop();
  bad.revised.documents[0].sections[0].text = 7;
  assert.throws(() => validateScenario(bad), /sections\[0\]\.text/);
});

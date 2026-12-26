const decisions = new Set(["unchanged", "review", "reject"]);

function requireValue(condition, path, expected) {
  if (!condition) throw new Error(path + ": expected " + expected + ".");
}

function record(value, path) {
  requireValue(value && typeof value === "object" && !Array.isArray(value), path, "an object");
}

function strings(value, path, keys) {
  for (const key of keys) {
    requireValue(typeof value[key] === "string" && value[key].trim() !== "", path + "." + key, "a non-empty string");
  }
}

function rows(value, path, validate, uniqueIds = false) {
  requireValue(Array.isArray(value), path, "an array");
  const ids = new Set();
  for (const [index, row] of value.entries()) {
    const item = path + "[" + index + "]";
    record(row, item);
    validate(row, item);
    if (uniqueIds) {
      requireValue(!ids.has(row.id), item + ".id", "a unique identifier");
      ids.add(row.id);
    }
  }
}

function link(value, path, proposed = false) {
  record(value, path);
  strings(value, path, ["documentId", "revision", "sectionId", "excerpt"]);
  if (proposed || Object.hasOwn(value, "sourceDigest")) strings(value, path, ["sourceDigest"]);
}

function tracePath(value, path) {
  requireValue(Array.isArray(value) && value.every((node) => typeof node === "string" && node.trim()), path, "an array of node IDs");
}

export function validateDocument(document, path = "document") {
  record(document, path);
  strings(document, path, ["id", "title", "revision"]);
  rows(document.sections, path + ".sections", (section, sectionAt) => {
    strings(section, sectionAt, ["id", "heading", "text"]);
  }, true);
  return document;
}

function snapshot(value, path) {
  record(value, path);
  rows(value.documents, path + ".documents", validateDocument, true);
  rows(value.requirements, path + ".requirements", (requirement, at) => {
    strings(requirement, at, ["id", "title", "text", "revision"]);
    if (requirement.approvedPath != null) tracePath(requirement.approvedPath, at + ".approvedPath");
    if (requirement.approvedLink != null) link(requirement.approvedLink, at + ".approvedLink");
  }, true);
  rows(value.edges, path + ".edges", (edge, at) => {
    strings(edge, at, ["from", "to"]);
    requireValue(!edge.from.includes("\u0000") && !edge.to.includes("\u0000"), at, "node IDs without null characters");
  });
}

export function validateScenario(value, { benchmark = false } = {}) {
  record(value, "scenario");
  strings(value, "scenario", ["id", "baselineRevision", "revisedRevision"]);
  if (Object.hasOwn(value, "minimumConfidence")) {
    requireValue(
      Number.isFinite(value.minimumConfidence) && value.minimumConfidence >= 0 && value.minimumConfidence <= 1,
      "scenario.minimumConfidence", "a number from 0 to 1",
    );
  }
  snapshot(value.baseline, "baseline");
  snapshot(value.revised, "revised");
  rows(value.cases, "cases", (fixture, at) => {
    strings(fixture, at, ["id", "title"]);
    record(fixture.proposal, at + ".proposal");
    strings(fixture.proposal, at + ".proposal", ["requirementId"]);
    link(fixture.proposal.link, at + ".proposal.link", true);
    tracePath(fixture.proposal.path, at + ".proposal.path");
    if (benchmark) {
      record(fixture.expected, at + ".expected");
      strings(fixture.expected, at + ".expected", ["decision", "reason"]);
      requireValue(decisions.has(fixture.expected.decision), at + ".expected.decision", "unchanged, review, or reject");
    }
  }, true);
  requireValue(value.cases.length > 0, "cases", "at least one proposal");
  return value;
}

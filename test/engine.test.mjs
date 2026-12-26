import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCase, compareSnapshots, documentDigest, runAudit, runBenchmark, sha256 } from '../src/engine.mjs';
import { scenario } from '../data/scenario.mjs';

test('SHA-256 matches the standard abc test vector', async () => {
  assert.equal(await sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('all synthetic cases match their authored decision and reason', async () => {
  const report = await runBenchmark(scenario);
  assert.deepEqual(report.summary, {
    total: 9,
    matched: 9,
    mismatched: 0,
    decisionCounts: { review: 4, reject: 4, unchanged: 1 },
  });
});

test('requirement-only edits appear in the snapshot diff and go to review', async () => {
  const report = await runAudit(scenario, 'IMPACT-909');
  const requirementChange = report.changes.requirements.find((item) => item.id === 'REQ-909');
  const result = report.results[0];

  assert.equal(requirementChange.status, 'content_changed');
  assert.equal(requirementChange.textChanged, true);
  assert.equal(result.decision, 'review');
  assert.equal(result.reason, 'requirement_text_changed');
  assert.equal(result.previousPath.length, 4);
  assert.deepEqual(result.previousPath, result.proposedPath);
  assert.equal(result.link.revision, result.currentDocument.revision);
  assert.equal(result.link.sourceDigest, await documentDigest(result.currentDocument));
});

test('requirement revision changes go to review even when wording and evidence are identical', async () => {
  const revisedScenario = structuredClone(scenario);
  revisedScenario.revised.requirements.find((item) => item.id === 'REQ-404').revision = 'r02';

  const result = await analyzeCase(revisedScenario, revisedScenario.cases.find((item) => item.id === 'IMPACT-404'));
  assert.equal(result.decision, 'review');
  assert.equal(result.reason, 'requirement_revision_changed');
});

test('same-label source edits cannot silently preserve a prior approval', async () => {
  const revisedScenario = structuredClone(scenario);
  const fixture = revisedScenario.cases.find((item) => item.id === 'IMPACT-404');
  const document = revisedScenario.revised.documents.find((item) => item.id === 'DOC-QA-008');
  document.sections[0].text = 'Confirm the assembly traveler includes the required operator, station, and batch fields.';
  fixture.proposal.link.excerpt = document.sections[0].text;
  fixture.proposal.link.sourceDigest = await documentDigest(document);

  const result = await analyzeCase(revisedScenario, fixture);
  assert.equal(document.revision, 'r01');
  assert.equal(result.decision, 'review');
  assert.equal(result.reason, 'source_content_changed');
  assert.equal(result.impact.previousRevision, result.impact.currentRevision);
  assert.notEqual(result.impact.previousDocumentDigest, result.impact.currentDocumentDigest);
});

test('paths with extra hops are rejected even if every supplied edge exists', async () => {
  const revisedScenario = structuredClone(scenario);
  const fixture = revisedScenario.cases.find((item) => item.id === 'IMPACT-404');
  fixture.proposal.path = ['REQ-404', 'CTRL-404', 'EXTRA-NODE', 'DOC-QA-008', 'DOC-QA-008#S-03'];
  revisedScenario.revised.edges.push(
    { from: 'CTRL-404', to: 'EXTRA-NODE' },
    { from: 'EXTRA-NODE', to: 'DOC-QA-008' },
  );

  const result = await analyzeCase(revisedScenario, fixture);
  assert.equal(result.decision, 'reject');
  assert.equal(result.reason, 'path_not_in_graph');
});

test('a tampered historical digest is exposed as invalid baseline provenance', async () => {
  const revisedScenario = structuredClone(scenario);
  revisedScenario.baseline.requirements.find((item) => item.id === 'REQ-404').approvedLink.sourceDigest = `sha256:${'0'.repeat(64)}`;

  const result = await analyzeCase(revisedScenario, revisedScenario.cases.find((item) => item.id === 'IMPACT-404'));
  assert.equal(result.decision, 'reject');
  assert.equal(result.reason, 'baseline_provenance_mismatch');
});

test('an exact source, link, and four-node path remains unaffected', async () => {
  const result = await analyzeCase(scenario, scenario.cases.find((item) => item.id === 'IMPACT-404'));
  assert.equal(result.decision, 'unchanged');
  assert.equal(result.reason, 'approval_unaffected');
});

test('snapshot diff reports requirement revision, text, and document section changes', async () => {
  const changes = compareSnapshots(scenario.baseline, scenario.revised);
  const editedRequirement = changes.requirements.find((item) => item.id === 'REQ-909');
  const editedDocument = changes.documents.find((item) => item.id === 'DOC-WI-014');

  assert.equal(editedRequirement.status, 'content_changed');
  assert.equal(editedRequirement.textChanged, true);
  assert.equal(editedDocument.status, 'revised');
  assert.deepEqual(editedDocument.changedSections, ['S-04']);
});

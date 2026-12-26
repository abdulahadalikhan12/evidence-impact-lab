import { documentDigest } from '../src/engine.mjs';

const section = (id, heading, text) => ({ id, heading, text });
const document = (id, title, revision, sections) => ({ id, title, revision, sections });
const linkPath = (requirementId, controlId, documentId, sectionId) => [
  requirementId,
  controlId,
  documentId,
  `${documentId}#${sectionId}`,
];

const baselineDocuments = [
  document('DOC-WI-014', 'Bracket installation work instruction', 'r03', [
    section('S-04', 'Fastener setting', 'Set the rear mounting bracket screws to 2.0 N·m using the calibrated T4 driver.'),
    section('S-05', 'Completion record', 'Record the driver identifier and the completed check on the assembly traveler.'),
  ]),
  document('DOC-ARCH-002', 'Archived carton label checklist', 'r02', [
    section('S-01', 'Label review', 'Confirm the carton label matches the approved item code list before sealing.'),
  ]),
  document('DOC-SOP-013', 'Protective wrap process', 'r02', [
    section('S-02', 'Wrap inspection', 'Inspect the wrap for tears and confirm the closure seam is fully covered.'),
  ]),
  document('DOC-SOP-014', 'Protective wrap process, current edition', 'r01', [
    section('S-02', 'Wrap inspection', 'Inspect the wrap for tears and confirm the closure seam is fully covered.'),
  ]),
  document('DOC-QA-008', 'Traveler review checklist', 'r01', [
    section('S-03', 'Traveler check', 'Confirm the assembly traveler includes the required operator and station fields.'),
  ]),
  document('DOC-TEST-006', 'Bench test record', 'r05', [
    section('S-01', 'Indicator check', 'Verify the status indicator changes from amber to green after the self-check completes.'),
  ]),
  document('DOC-CHK-008', 'Incoming parts checklist', 'r03', [
    section('S-01', 'Part identity', 'Match the received part identifier to the purchase order and receiving record.'),
  ]),
  document('DOC-TRAIN-011', 'Operator practice guide', 'r02', [
    section('S-02', 'Practice sign-off', 'The trainer records the practice run and initials the skills checklist.'),
  ]),
  document('DOC-TEST-012', 'Alternate bench test record', 'r04', [
    section('S-01', 'Power-on check', 'Confirm the display is readable after power-on and record the result.'),
  ]),
];

const revisedDocuments = baselineDocuments
  .filter((item) => item.id !== 'DOC-ARCH-002')
  .map((item) => item.id === 'DOC-WI-014'
    ? document(item.id, item.title, 'r04', [
      section('S-04', 'Fastener setting', 'Set the rear mounting bracket screws to 2.4 N·m using the calibrated T4 driver, then record the setting.'),
      section('S-05', 'Completion record', item.sections[1].text),
    ])
    : document(item.id, item.title, item.revision, item.sections.map(({ id, heading, text }) => section(id, heading, text))));

const requirementSpecs = [
  ['REQ-101', 'Bracket fasteners use the current work-instruction setting.', 'CTRL-101', 'DOC-WI-014', 'S-04'],
  ['REQ-202', 'Carton labels are checked against the approved item code list.', 'CTRL-202', 'DOC-ARCH-002', 'S-01'],
  ['REQ-303', 'Protective wrap closure is checked before the unit moves to packing.', 'CTRL-303', 'DOC-SOP-013', 'S-02'],
  ['REQ-404', 'Assembly travelers contain the required operator and station fields.', 'CTRL-404', 'DOC-QA-008', 'S-03'],
  ['REQ-505', 'The status indicator is checked after the bench self-check.', 'CTRL-505', 'DOC-TEST-006', 'S-01'],
  ['REQ-606', 'Received part identity is compared to the order and receiving record.', 'CTRL-606', 'DOC-CHK-008', 'S-01'],
  ['REQ-707', 'Operator practice completion is recorded before independent work.', 'CTRL-707', 'DOC-TRAIN-011', 'S-02'],
  ['REQ-808', 'Display readability is checked at power-on.', 'CTRL-808', 'DOC-TEST-012', 'S-01'],
  ['REQ-909', 'Indicator verification evidence', 'CTRL-909', 'DOC-TEST-006', 'S-01'],
];

const requirementText = (id) => id === 'REQ-909'
  ? 'The status indicator is checked after the bench self-check.'
  : requirementSpecs.find(([requirementId]) => requirementId === id)?.[1];

const baselinePaths = new Map();
const revisedPaths = new Map();
for (const [requirementId, , controlId, documentId, sectionId] of requirementSpecs) {
  const path = linkPath(requirementId, controlId, documentId, sectionId);
  baselinePaths.set(requirementId, path);
  revisedPaths.set(requirementId, path);
}
revisedPaths.delete('REQ-202');
  revisedPaths.set('REQ-303', linkPath('REQ-303', 'CTRL-303', 'DOC-SOP-014', 'S-02'));

function edgesFromPaths(paths) {
  return [...paths.values()].flatMap((path) => path.slice(0, -1).map((from, index) => ({ from, to: path[index + 1] })));
}

const baseline = {
  requirements: await Promise.all(requirementSpecs.map(async ([id, title, , documentId, sectionId]) => {
    const source = baselineDocuments.find((item) => item.id === documentId);
    const sourceSection = source.sections.find((item) => item.id === sectionId);
    return {
      id,
      title,
      text: requirementText(id),
      revision: 'r01',
      approvedPath: baselinePaths.get(id),
      approvedLink: {
        documentId,
        revision: source.revision,
        sectionId,
        excerpt: sourceSection.text,
        sourceDigest: await documentDigest(source),
      },
    };
  })),
  documents: baselineDocuments,
  edges: edgesFromPaths(baselinePaths),
};

const revised = {
  requirements: requirementSpecs.map(([id, title]) => ({
    id,
    title,
    text: id === 'REQ-909' ? 'The status indicator must turn green after the bench self-check.' : requirementText(id),
    revision: 'r01',
  })),
  documents: revisedDocuments,
  edges: edgesFromPaths(revisedPaths),
};

async function proposal(requirementId, controlId, source, sectionId, excerpt, confidence, sourceDigest = null) {
  return {
    requirementId,
    confidence,
    link: {
      documentId: source.id,
      revision: source.revision,
      sectionId,
      excerpt,
      sourceDigest: sourceDigest ?? await documentDigest(source),
    },
    path: linkPath(requirementId, controlId, source.id, sectionId),
  };
}

const getCurrent = (id) => revisedDocuments.find((item) => item.id === id);
const getBaseline = (id) => baselineDocuments.find((item) => item.id === id);

export const scenario = {
  id: 'fieldkit-k2-release-4-3',
  product: 'FieldKit K2 countertop brewer',
  title: 'Release 4.3 change set',
  baselineRevision: 'REL-4.2',
  revisedRevision: 'REL-4.3',
  minimumConfidence: 0.72,
  baseline,
  revised,
  cases: [
    {
      id: 'IMPACT-101',
      title: 'Fastener setting changed',
      kind: 'positive',
      subtitle: 'Current source revision with a changed cited section',
      expected: { decision: 'review', reason: 'source_revision_changed' },
      proposal: await proposal('REQ-101', 'CTRL-101', getCurrent('DOC-WI-014'), 'S-04', 'Set the rear mounting bracket screws to 2.4 N·m using the calibrated T4 driver, then record the setting.', 0.97),
    },
    {
      id: 'IMPACT-202',
      title: 'Archived label evidence removed',
      kind: 'negative',
      subtitle: 'Previously linked source is absent from the revised snapshot',
      expected: { decision: 'reject', reason: 'evidence_deleted' },
      proposal: await proposal('REQ-202', 'CTRL-202', getBaseline('DOC-ARCH-002'), 'S-01', 'Confirm the carton label matches the approved item code list before sealing.', 0.96),
    },
    {
      id: 'IMPACT-303',
      title: 'Wrap evidence relinked',
      kind: 'positive',
      subtitle: 'Valid new source and graph path differ from the baseline approval',
      expected: { decision: 'review', reason: 'evidence_relinked' },
      proposal: await proposal('REQ-303', 'CTRL-303', getCurrent('DOC-SOP-014'), 'S-02', 'Inspect the wrap for tears and confirm the closure seam is fully covered.', 0.92),
    },
    {
      id: 'IMPACT-404',
      title: 'Traveler approval unaffected',
      kind: 'positive',
      subtitle: 'Exact source, section, citation, and graph path remain unchanged',
      expected: { decision: 'unchanged', reason: 'approval_unaffected' },
      proposal: await proposal('REQ-404', 'CTRL-404', getCurrent('DOC-QA-008'), 'S-03', 'Confirm the assembly traveler includes the required operator and station fields.', 0.98),
    },
    {
      id: 'IMPACT-505',
      title: 'Source checksum does not match',
      kind: 'negative',
      subtitle: 'Correct source text paired with invalid provenance metadata',
      expected: { decision: 'reject', reason: 'provenance_mismatch' },
      proposal: await proposal('REQ-505', 'CTRL-505', getCurrent('DOC-TEST-006'), 'S-01', 'Verify the status indicator changes from amber to green after the self-check completes.', 0.94, `sha256:${'0'.repeat(64)}`),
    },
    {
      id: 'IMPACT-606',
      title: 'Excerpt is not in the cited source',
      kind: 'negative',
      subtitle: 'Valid source checksum with a fabricated quoted passage',
      expected: { decision: 'reject', reason: 'fabricated_excerpt' },
      proposal: await proposal('REQ-606', 'CTRL-606', getCurrent('DOC-CHK-008'), 'S-01', 'Inspect the component for hidden cracks under blue light.', 0.95),
    },
    {
      id: 'IMPACT-707',
      title: 'Low-confidence link needs review',
      kind: 'ambiguous',
      subtitle: 'Exact citation and path, but confidence is below the local threshold',
      expected: { decision: 'review', reason: 'low_confidence' },
      proposal: await proposal('REQ-707', 'CTRL-707', getCurrent('DOC-TRAIN-011'), 'S-02', 'The trainer records the practice run and initials the skills checklist.', 0.56),
    },
    {
      id: 'IMPACT-808',
      title: 'Proposed graph edge is missing',
      kind: 'negative',
      subtitle: 'Exact source exists, but the revised graph does not support the claimed path',
      expected: { decision: 'reject', reason: 'path_not_in_graph' },
      proposal: {
        ...await proposal('REQ-808', 'CTRL-808', getCurrent('DOC-TEST-006'), 'S-01', 'Verify the status indicator changes from amber to green after the self-check completes.', 0.93),
      },
    },
    {
      id: 'IMPACT-909',
      title: 'Requirement wording changed',
      kind: 'positive',
      subtitle: 'Same four-node path and exact source citation; requirement text changed',
      expected: { decision: 'review', reason: 'requirement_text_changed' },
      proposal: await proposal('REQ-909', 'CTRL-909', getCurrent('DOC-TEST-006'), 'S-01', 'Verify the status indicator changes from amber to green after the self-check completes.', 0.96),
    },
  ],
};

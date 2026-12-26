export const MIN_CONFIDENCE = 0.72;

export async function sha256(input) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function documentDigest(document) {
  const canonical = JSON.stringify([
    document.id,
    document.title,
    document.revision,
    [...document.sections]
      .map(({ id, heading, text }) => [id, heading, text])
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0),
  ]);
  return `sha256:${await sha256(canonical)}`;
}

export function compareSnapshots(baseline, revised) {
  const baselineRequirements = new Map(baseline.requirements.map((requirement) => [requirement.id, requirement]));
  const revisedRequirements = new Map(revised.requirements.map((requirement) => [requirement.id, requirement]));
  const requirementIds = [...new Set([...baselineRequirements.keys(), ...revisedRequirements.keys()])].sort();
  const requirements = requirementIds.map((id) => {
    const before = baselineRequirements.get(id);
    const after = revisedRequirements.get(id);
    if (!before) {
      return { id, title: after.title, status: 'added', beforeRevision: null, afterRevision: after.revision ?? null, textChanged: false };
    }
    if (!after) {
      return { id, title: before.title, status: 'deleted', beforeRevision: before.revision ?? null, afterRevision: null, textChanged: false };
    }
    const beforeText = before.text ?? before.title;
    const afterText = after.text ?? after.title;
    const textChanged = beforeText !== afterText;
    const titleChanged = before.title !== after.title;
    const revisionChanged = before.revision !== after.revision;
    return {
      id,
      title: after.title,
      status: revisionChanged ? 'revised' : textChanged || titleChanged ? 'content_changed' : 'unchanged',
      beforeRevision: before.revision ?? null,
      afterRevision: after.revision ?? null,
      textChanged,
      titleChanged,
    };
  });

  const baselineDocuments = new Map(baseline.documents.map((document) => [document.id, document]));
  const revisedDocuments = new Map(revised.documents.map((document) => [document.id, document]));
  const documentIds = [...new Set([...baselineDocuments.keys(), ...revisedDocuments.keys()])].sort();

  const documents = documentIds.map((id) => {
    const before = baselineDocuments.get(id);
    const after = revisedDocuments.get(id);
    if (!before) {
      return { id, title: after.title, status: 'added', beforeRevision: null, afterRevision: after.revision, changedSections: [] };
    }
    if (!after) {
      return { id, title: before.title, status: 'deleted', beforeRevision: before.revision, afterRevision: null, titleChanged: false, changedSections: before.sections.map((section) => section.id) };
    }

    const oldSections = new Map(before.sections.map((section) => [section.id, section]));
    const newSections = new Map(after.sections.map((section) => [section.id, section]));
    const sectionIds = [...new Set([...oldSections.keys(), ...newSections.keys()])].sort();
    const changedSections = sectionIds.filter((sectionId) => {
      const oldSection = oldSections.get(sectionId);
      const newSection = newSections.get(sectionId);
      return !oldSection || !newSection || oldSection.heading !== newSection.heading || oldSection.text !== newSection.text;
    });
    const versionChanged = before.revision !== after.revision;
    const titleChanged = before.title !== after.title;
    return {
      id,
      title: after.title,
      status: versionChanged ? 'revised' : changedSections.length || titleChanged ? 'content_changed' : 'unchanged',
      beforeRevision: before.revision,
      afterRevision: after.revision,
      titleChanged,
      changedSections,
    };
  });

  const edgeKey = ({ from, to }) => `${from}\u0000${to}`;
  const oldEdges = new Map(baseline.edges.map((edge) => [edgeKey(edge), edge]));
  const newEdges = new Map(revised.edges.map((edge) => [edgeKey(edge), edge]));
  const addedEdges = [...newEdges.entries()].filter(([key]) => !oldEdges.has(key)).map(([, edge]) => edge);
  const removedEdges = [...oldEdges.entries()].filter(([key]) => !newEdges.has(key)).map(([, edge]) => edge);

  return { requirements, documents, edges: { added: addedEdges, removed: removedEdges } };
}

function getDocument(snapshot, id) {
  return snapshot.documents.find((document) => document.id === id);
}

function getRequirement(snapshot, id) {
  return snapshot.requirements.find((requirement) => requirement.id === id);
}

function samePath(left = [], right = []) {
  return left.length === right.length && left.every((node, index) => node === right[index]);
}

function pathExists(path, edges) {
  if (!Array.isArray(path) || path.length < 2) return false;
  const edgeSet = new Set(edges.map(({ from, to }) => `${from}\u0000${to}`));
  return path.slice(0, -1).every((from, index) => edgeSet.has(`${from}\u0000${path[index + 1]}`));
}

function result(decision, reason, message, extra = {}) {
  return { decision, reason, message, flags: [{ code: reason, severity: decision === 'reject' ? 'blocking' : decision === 'review' ? 'review' : 'informational', message }], ...extra };
}

export async function analyzeCase(scenario, fixture) {
  const proposal = fixture.proposal;
  const link = proposal.link;
  const requirement = getRequirement(scenario.revised, proposal.requirementId);
  const previousRequirement = getRequirement(scenario.baseline, proposal.requirementId);

  if (!requirement) {
    return result('reject', 'requirement_missing', `Requirement ${proposal.requirementId} is absent from the revised snapshot.`);
  }

  const currentDocument = getDocument(scenario.revised, link.documentId);
  const previousDocument = getDocument(scenario.baseline, link.documentId);
  if (!currentDocument) {
    const wasDeleted = Boolean(previousDocument);
    return result(
      'reject',
      wasDeleted ? 'evidence_deleted' : 'evidence_not_found',
      wasDeleted
        ? `${link.documentId} existed in the baseline but is missing from the revised snapshot.`
        : `${link.documentId} does not exist in either snapshot.`,
      { link, previousDocument: previousDocument ?? null },
    );
  }

  if (link.revision !== currentDocument.revision) {
    return result('reject', 'stale_revision', `Proposal pins ${link.revision}; the revised source is ${currentDocument.revision}.`, { link, currentDocument });
  }

  const section = currentDocument.sections.find((candidate) => candidate.id === link.sectionId);
  if (!section) {
    return result('reject', 'section_missing', `Section ${link.sectionId} is absent from ${currentDocument.id} ${currentDocument.revision}.`, { link, currentDocument });
  }

  const actualDigest = await documentDigest(currentDocument);
  if (link.sourceDigest !== actualDigest) {
    return result('reject', 'provenance_mismatch', `The proposed checksum does not match the exact ${currentDocument.id} ${currentDocument.revision} source snapshot.`, {
      link,
      currentDocument,
      actualDigest,
    });
  }

  if (typeof link.excerpt !== 'string' || link.excerpt.length === 0 || !section.text.includes(link.excerpt)) {
    return result('reject', 'fabricated_excerpt', `The proposed excerpt is not present verbatim in ${currentDocument.id} § ${section.id}.`, {
      link,
      currentDocument,
      section,
    });
  }

  const expectedPathEnd = `${currentDocument.id}#${section.id}`;
  if (proposal.path?.length !== 4 || proposal.path[0] !== proposal.requirementId || proposal.path[2] !== currentDocument.id || proposal.path[3] !== expectedPathEnd || !pathExists(proposal.path, scenario.revised.edges)) {
    return result('reject', 'path_not_in_graph', 'At least one proposed requirement → control → document → section edge is missing from the revised graph.', {
      link,
      currentDocument,
      section,
      proposedPath: proposal.path ?? [],
    });
  }

  if (!Number.isFinite(proposal.confidence) || proposal.confidence < 0 || proposal.confidence > 1) {
    return result('reject', 'invalid_confidence', 'Proposal confidence must be a number from 0 to 1.', { link, currentDocument, section });
  }

  const previousPath = previousRequirement?.approvedPath ?? [];
  const previousLink = previousRequirement?.approvedLink ?? null;
  const previousApprovedDocument = previousLink ? getDocument(scenario.baseline, previousLink.documentId) : null;
  const requirementTextChanged = Boolean(previousRequirement && (previousRequirement.text ?? previousRequirement.title) !== (requirement.text ?? requirement.title));
  const requirementTitleChanged = Boolean(previousRequirement && previousRequirement.title !== requirement.title);
  const requirementRevisionChanged = Boolean(previousRequirement && previousRequirement.revision !== requirement.revision);
  if (previousRequirement && (requirementTextChanged || requirementTitleChanged || requirementRevisionChanged)) {
    return result('review', requirementRevisionChanged ? 'requirement_revision_changed' : 'requirement_text_changed', requirementRevisionChanged
      ? `Requirement ${requirement.id} advanced from ${previousRequirement.revision ?? 'an unversioned baseline'} to ${requirement.revision ?? 'an unversioned revision'}.`
      : `Requirement ${requirement.id} text changed while its evidence proposal was evaluated.`, {
      link,
      currentDocument,
      section,
      previousPath,
      proposedPath: proposal.path,
      impact: { requirementTextChanged, requirementTitleChanged, requirementRevisionChanged },
    });
  }

  const previousApprovedDigest = previousLink?.sourceDigest && previousApprovedDocument
    ? await documentDigest(previousApprovedDocument)
    : null;
  if (previousApprovedDigest && previousLink.sourceDigest !== previousApprovedDigest) {
    return result('reject', 'baseline_provenance_mismatch', `The baseline approval checksum does not match the stored ${previousApprovedDocument.id} ${previousApprovedDocument.revision} snapshot.`, {
      link,
      currentDocument,
      section,
      previousPath,
      proposedPath: proposal.path,
      impact: { baselineDigest: previousLink.sourceDigest, storedBaselineDigest: previousApprovedDigest },
    });
  }
  const previousPathChanged = previousPath.length > 0 && !samePath(previousPath, proposal.path);
  const previousDocumentId = previousPath[2] ?? null;
  const relinked = Boolean(previousDocumentId && previousDocumentId !== link.documentId);
  const sourceRevisionChanged = Boolean(previousDocument && previousDocument.revision !== currentDocument.revision);
  const previousDocumentDigest = previousDocument === previousApprovedDocument && previousApprovedDigest
    ? previousApprovedDigest
    : previousDocument ? await documentDigest(previousDocument) : null;
  const sourceContentChanged = Boolean(previousDocument && previousDocumentDigest !== actualDigest);
  const previousSection = previousDocument?.sections.find((candidate) => candidate.id === link.sectionId);
  const sectionChanged = Boolean(previousSection && (previousSection.heading !== section.heading || previousSection.text !== section.text));

  if (relinked) {
    return result('review', 'evidence_relinked', `Evidence moved from ${previousDocumentId} to ${link.documentId}; a reviewer must confirm the new trace.`, {
      link,
      currentDocument,
      section,
      previousPath,
      proposedPath: proposal.path,
      impact: { previousDocumentId, currentDocumentId: link.documentId, sourceRevisionChanged, sourceContentChanged, sectionChanged },
    });
  }

  if (sourceRevisionChanged || sourceContentChanged) {
    return result('review', sourceRevisionChanged ? 'source_revision_changed' : 'source_content_changed', sourceRevisionChanged
      ? `The linked source advanced from ${previousDocument.revision} to ${currentDocument.revision}${sectionChanged ? ' and this cited section changed' : '; the cited section is text-identical'}.`
      : `The ${currentDocument.id} content changed while its revision label remained ${currentDocument.revision}${sectionChanged ? ', including the cited section' : ' in another section'}.`, {
      link,
      currentDocument,
      section,
      previousPath,
      proposedPath: proposal.path,
      impact: { previousRevision: previousDocument.revision, currentRevision: currentDocument.revision, previousDocumentDigest, currentDocumentDigest: actualDigest, sectionChanged },
    });
  }

  if (previousPathChanged) {
    return result('review', 'graph_path_changed', 'The proposed trace differs from the last approved graph path.', {
      link,
      currentDocument,
      section,
      previousPath,
      proposedPath: proposal.path,
    });
  }

  if (!previousPath.length || !previousLink) {
    return result('review', 'new_link', 'There is no baseline approval for this link; a reviewer must make the first disposition.', {
      link,
      currentDocument,
      section,
      previousPath,
      proposedPath: proposal.path,
    });
  }

  if (proposal.confidence < (scenario.minimumConfidence ?? MIN_CONFIDENCE)) {
    return result('review', 'low_confidence', `Confidence ${(proposal.confidence * 100).toFixed(0)}% is below the ${(scenario.minimumConfidence ?? MIN_CONFIDENCE) * 100}% review threshold.`, {
      link,
      currentDocument,
      section,
      previousPath,
      proposedPath: proposal.path,
      impact: { confidence: proposal.confidence, threshold: scenario.minimumConfidence ?? MIN_CONFIDENCE },
    });
  }

  const approvedLinkStillMatches = previousLink.documentId === link.documentId
    && previousLink.revision === link.revision
    && previousLink.sectionId === link.sectionId
    && previousLink.excerpt === link.excerpt;
  if (!approvedLinkStillMatches) {
    return result('review', 'approved_link_changed', 'The proposal changed an approved citation field and needs a reviewer disposition.', {
      link,
      currentDocument,
      section,
      previousPath,
      proposedPath: proposal.path,
    });
  }

  return result('unchanged', 'approval_unaffected', 'The source revision, cited section, provenance, and approved graph path are unchanged.', {
    link,
    currentDocument,
    section,
    previousPath,
    proposedPath: proposal.path,
  });
}

export async function runBenchmark(scenario) {
  const results = await Promise.all(scenario.cases.map(async (fixture) => {
    const actual = await analyzeCase(scenario, fixture);
    const matches = actual.decision === fixture.expected.decision && actual.reason === fixture.expected.reason;
    return {
      id: fixture.id,
      title: fixture.title,
      expected: fixture.expected,
      actual: { decision: actual.decision, reason: actual.reason },
      matches,
      message: actual.message,
    };
  }));
  const decisionCounts = results.reduce((counts, item) => {
    counts[item.actual.decision] = (counts[item.actual.decision] ?? 0) + 1;
    return counts;
  }, {});
  const matched = results.filter((item) => item.matches).length;
  return {
    kind: 'synthetic-fixture-benchmark',
    scenario: scenario.id,
    summary: { total: results.length, matched, mismatched: results.length - matched, decisionCounts },
    results,
    limitations: 'This suite measures agreement with authored synthetic fixtures only; it is not a production validation or an estimate of real-world accuracy.',
  };
}

export async function runAudit(scenario, onlyCaseId = null) {
  const fixtures = onlyCaseId ? scenario.cases.filter((fixture) => fixture.id === onlyCaseId) : scenario.cases;
  if (onlyCaseId && fixtures.length === 0) throw new Error(`Unknown case: ${onlyCaseId}`);
  const changes = compareSnapshots(scenario.baseline, scenario.revised);
  const results = await Promise.all(fixtures.map(async (fixture) => ({
    id: fixture.id,
    title: fixture.title,
    requirementId: fixture.proposal.requirementId,
    proposal: fixture.proposal,
    ...await analyzeCase(scenario, fixture),
  })));
  const summary = results.reduce((counts, item) => {
    counts[item.decision] = (counts[item.decision] ?? 0) + 1;
    return counts;
  }, { unchanged: 0, review: 0, reject: 0 });
  return {
    kind: 'revision-impact-audit',
    scenario: scenario.id,
    baselineRevision: scenario.baselineRevision,
    revisedRevision: scenario.revisedRevision,
    summary: { total: results.length, ...summary, actionRequired: summary.review + summary.reject },
    changes,
    results,
    limitations: 'Deterministic local checks only. Quote presence and valid provenance do not prove semantic sufficiency. Human review remains necessary for changed, new, or ambiguous links.',
  };
}

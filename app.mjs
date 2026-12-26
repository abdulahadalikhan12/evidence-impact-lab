import { compareSnapshots, documentDigest, runAudit } from './src/engine.mjs';
import { scenario } from './data/scenario.mjs';

const app = document.querySelector('#app');
const dialog = document.querySelector('#source-dialog');
const dialogContent = document.querySelector('#source-dialog-content');
const storageKey = 'evidence-impact-lab:dispositions:v1';
const audit = await runAudit(scenario);
const snapshotChanges = compareSnapshots(scenario.baseline, scenario.revised);

let selectedId = scenario.cases.find((fixture) => audit.results.find((item) => item.id === fixture.id)?.decision === 'review')?.id ?? scenario.cases[0].id;
let activeFilter = 'all';
let searchQuery = '';
let dispositions = readDispositions();

function readDispositions() {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function caseResult(caseId) {
  return audit.results.find((item) => item.id === caseId);
}

function caseFixture(caseId) {
  return scenario.cases.find((item) => item.id === caseId);
}

function displayStatus(result) {
  const disposition = dispositions[result.id];
  if (disposition) return disposition.action;
  return result.decision === 'unchanged' ? 'unaffected' : result.decision === 'reject' ? 'blocked' : 'review';
}

function visibleResults() {
  return audit.results.filter((result) => {
    const status = displayStatus(result);
    const matchesFilter = activeFilter === 'all'
      || (activeFilter === 'review' && ['review', 'deferred'].includes(status))
      || (activeFilter === 'blocked' && ['blocked', 'rejected'].includes(status))
      || (activeFilter === 'unaffected' && ['unaffected', 'approved'].includes(status));
    const query = searchQuery.trim().toLowerCase();
    const matchesSearch = !query || `${result.id} ${result.title} ${result.requirementId} ${result.reason}`.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });
}

function badgeClass(status) {
  if (status === 'blocked' || status === 'rejected') return 'badge badge-blocked';
  if (status === 'unaffected' || status === 'approved') return 'badge badge-clear';
  if (status === 'deferred') return 'badge badge-deferred';
  return 'badge badge-review';
}

function formatStatus(status) {
  return ({
    blocked: 'Blocked',
    rejected: 'Rejected',
    unaffected: 'Unaffected',
    approved: 'Approved',
    deferred: 'Deferred',
    review: 'Review',
  })[status] ?? status;
}

function renderListItem(result) {
  const selected = result.id === selectedId;
  const status = displayStatus(result);
  const glyph = result.decision === 'reject' ? '!' : result.decision === 'review' ? '↻' : '✓';
  return `<li>
    <button class="change-row${selected ? ' is-selected' : ''}" type="button" data-select="${escapeHTML(result.id)}" aria-current="${selected ? 'true' : 'false'}">
      <span class="row-mark ${result.decision === 'reject' ? 'mark-blocked' : result.decision === 'review' ? 'mark-review' : 'mark-clear'}" aria-hidden="true">${glyph}</span>
      <span class="row-copy"><span class="row-title">${escapeHTML(result.title)}</span><span class="row-meta">${escapeHTML(result.id)} · ${escapeHTML(result.requirementId)}</span></span>
      <span class="${badgeClass(status)}">${escapeHTML(formatStatus(status))}</span>
    </button>
  </li>`;
}

function pathMarkup(path, label, type) {
  if (!path?.length) return `<div class="path-empty">No baseline path recorded.</div>`;
  return `<div class="path-line ${type}"><span class="path-label">${escapeHTML(label)}</span><div class="path-nodes">${path.map((node, index) => `<span class="path-node">${escapeHTML(node)}</span>${index < path.length - 1 ? '<span class="path-arrow" aria-hidden="true">→</span>' : ''}`).join('')}</div></div>`;
}

function getBaselinePath(result) {
  const requirement = scenario.baseline.requirements.find((item) => item.id === result.requirementId);
  return result.previousPath?.length ? result.previousPath : requirement?.approvedPath ?? [];
}

function getBaselineDocument(result) {
  const path = getBaselinePath(result);
  const documentId = path[2] ?? result.link?.documentId;
  return scenario.baseline.documents.find((item) => item.id === documentId);
}

function getBaselineSection(result) {
  const path = getBaselinePath(result);
  const sectionId = path.at(-1)?.split('#')[1] ?? result.link?.sectionId;
  return getBaselineDocument(result)?.sections.find((item) => item.id === sectionId);
}

function requirementDiff(result) {
  const before = scenario.baseline.requirements.find((item) => item.id === result.requirementId);
  const after = scenario.revised.requirements.find((item) => item.id === result.requirementId);
  const beforeText = before?.text ?? before?.title ?? 'No baseline requirement';
  const afterText = after?.text ?? after?.title ?? 'Requirement missing from revised snapshot';
  const changed = Boolean(before && after && (beforeText !== afterText || before.revision !== after.revision));
  return `<section class="trace-section requirement-diff" aria-labelledby="requirement-title">
    <div class="section-heading"><div><p class="eyebrow">Requirement comparison</p><h3 id="requirement-title">${escapeHTML(result.requirementId)}</h3></div><span class="mini-count">${changed ? 'Changed · review' : 'Text unchanged'}</span></div>
    <div class="requirement-pair">
      <div class="requirement-side"><p class="eyebrow">Baseline${before?.revision ? ` · ${escapeHTML(before.revision)}` : ''}</p><p>${escapeHTML(beforeText)}</p></div>
      <div class="requirement-side requirement-current"><p class="eyebrow">Revised${after?.revision ? ` · ${escapeHTML(after.revision)}` : ''}</p><p>${escapeHTML(afterText)}</p></div>
    </div>
  </section>`;
}

function diffPanel(result, beforeDocument, beforeSection) {
  const afterDocument = result.currentDocument;
  const afterSection = result.section;
  if (!beforeDocument && !afterDocument) {
    return `<section class="evidence-pair" aria-label="Evidence comparison"><div class="evidence-side"><p class="eyebrow">Baseline</p><h3>Source unavailable</h3><p class="muted">No source snapshot could be resolved.</p></div><div class="evidence-side evidence-current"><p class="eyebrow">Revised</p><h3>Source unavailable</h3><p class="muted">No source snapshot could be resolved.</p></div></section>`;
  }

  const beforeSame = Boolean(beforeSection && afterSection && beforeSection.text === afterSection.text);
  const beforeTitle = beforeDocument ? `${beforeDocument.id} · ${beforeDocument.revision}` : 'No prior source';
  const afterTitle = afterDocument ? `${afterDocument.id} · ${afterDocument.revision}` : 'Missing from revised snapshot';
  const oldContent = beforeSection
    ? `<p class="section-name">§ ${escapeHTML(beforeSection.id)} · ${escapeHTML(beforeSection.heading)}</p><p class="evidence-quote${beforeSame ? '' : ' quote-removed'}">${escapeHTML(beforeSection.text)}</p>`
    : '<p class="muted">No prior linked section was found.</p>';
  const newContent = afterSection
    ? `<p class="section-name">§ ${escapeHTML(afterSection.id)} · ${escapeHTML(afterSection.heading)}</p><p class="evidence-quote${beforeSame ? '' : ' quote-added'}">${escapeHTML(afterSection.text)}</p>`
    : '<p class="missing-source">Evidence is not present in the revised source set.</p>';
  const changeLabel = !beforeDocument ? 'New source' : !afterDocument ? 'Deleted' : beforeSame ? 'Cited text unchanged' : 'Cited text changed';

  return `<section class="evidence-pair" aria-label="Baseline and revised evidence comparison">
    <div class="evidence-side">
      <div class="evidence-head"><p class="eyebrow">Baseline · ${escapeHTML(scenario.baselineRevision)}</p><button type="button" class="text-button" data-open-source="before">Open source</button></div>
      <h3>${escapeHTML(beforeTitle)}</h3>${oldContent}
    </div>
    <div class="evidence-side evidence-current">
      <div class="evidence-head"><p class="eyebrow">Revised · ${escapeHTML(scenario.revisedRevision)}</p><button type="button" class="text-button" data-open-source="after" ${afterDocument ? '' : 'disabled'}>Open source</button></div>
      <h3>${escapeHTML(afterTitle)}</h3>${newContent}
    </div>
    <div class="diff-stamp"><span aria-hidden="true">↔</span> ${escapeHTML(changeLabel)}</div>
  </section>`;
}

function renderInspector(result) {
  const baselinePath = getBaselinePath(result);
  const proposalPath = result.proposedPath ?? result.proposal?.path ?? [];
  const beforeDocument = getBaselineDocument(result);
  const beforeSection = getBaselineSection(result);
  const status = displayStatus(result);
  const disposition = dispositions[result.id];
  const canApprove = result.decision !== 'reject';
  const actionMarkup = result.decision === 'unchanged'
    ? `<div class="disposition-note"><span class="note-check" aria-hidden="true">✓</span><span>This approval is unaffected by the selected change.</span></div>`
    : `<div class="review-actions" aria-label="Reviewer disposition">
        <button class="button button-primary" type="button" data-disposition="approved" ${canApprove ? '' : 'disabled title="Invalid source or graph links cannot be approved by this demo."'}>Approve link</button>
        <button class="button button-secondary" type="button" data-disposition="rejected">Reject link</button>
        <button class="button button-quiet" type="button" data-disposition="deferred">Defer</button>
      </div>`;
  const confidence = Math.round((result.proposal?.confidence ?? 0) * 100);
  const graphDelta = result.impact?.requirementTextChanged || result.impact?.requirementRevisionChanged
    ? 'Requirement definition changed'
    : result.impact?.sourceRevisionChanged
      ? `Source ${escapeHTML(result.impact.previousRevision)} → ${escapeHTML(result.impact.currentRevision)}`
      : result.impact?.sourceContentChanged
        ? 'Source content changed under the same revision label'
        : result.reason === 'evidence_relinked' ? 'Evidence source changed' : null;

  return `<section class="inspector" aria-labelledby="inspection-title">
    <div class="inspector-topline"><span class="${badgeClass(status)}">${escapeHTML(formatStatus(status))}</span><span class="case-id">${escapeHTML(result.id)}</span><span class="confidence">AI confidence <strong>${confidence}%</strong></span></div>
    <h2 id="inspection-title">${escapeHTML(result.title)}</h2>
    <p class="inspector-intro">${escapeHTML(caseFixture(result.id)?.subtitle ?? '')}</p>
    <div class="decision-callout ${result.decision === 'reject' ? 'callout-blocked' : result.decision === 'review' ? 'callout-review' : 'callout-clear'}">
      <span class="callout-icon" aria-hidden="true">${result.decision === 'reject' ? '!' : result.decision === 'review' ? '↻' : '✓'}</span>
      <div><strong>${escapeHTML(result.reason.replaceAll('_', ' '))}</strong><p>${escapeHTML(result.message)}</p></div>
    </div>
    ${graphDelta ? `<p class="change-summary"><span class="tiny-square" aria-hidden="true"></span>${graphDelta}</p>` : ''}
    ${requirementDiff(result)}
    <section class="trace-section" aria-labelledby="trace-title">
      <div class="section-heading"><div><p class="eyebrow">Traceability</p><h3 id="trace-title">Impact path</h3></div><span class="mini-count">${baselinePath.length || 0} → ${proposalPath.length || 0} nodes</span></div>
      <div class="path-stack">${pathMarkup(baselinePath, 'Baseline', 'path-old')}${pathMarkup(proposalPath, 'Proposed', 'path-new')}</div>
    </section>
    <section class="trace-section" aria-labelledby="evidence-title">
      <div class="section-heading"><div><p class="eyebrow">Source comparison</p><h3 id="evidence-title">Evidence at the cited section</h3></div><span class="mini-count">Exact text check</span></div>
      ${diffPanel(result, beforeDocument, beforeSection)}
    </section>
    <section class="trace-section reviewer-section" aria-labelledby="reviewer-title">
      <div class="section-heading"><div><p class="eyebrow">Human checkpoint</p><h3 id="reviewer-title">Reviewer disposition</h3></div><span class="mini-count">Local browser only</span></div>
      ${actionMarkup}
      <div class="reviewer-result" role="status" aria-live="polite">${disposition ? `Recorded as ${escapeHTML(formatStatus(disposition.action).toLowerCase())} in this browser.` : result.decision === 'unchanged' ? 'No reviewer action is needed for this unchanged approval.' : result.decision === 'reject' ? 'This proposal is blocked until its source or graph provenance is corrected.' : 'No reviewer disposition recorded yet.'}</div>
    </section>
  </section>`;
}

function renderChangeSummary() {
  const revised = snapshotChanges.documents.filter((item) => ['revised', 'content_changed', 'deleted', 'added'].includes(item.status));
  const requirementChanges = snapshotChanges.requirements.filter((item) => ['revised', 'content_changed', 'deleted', 'added'].includes(item.status));
  const edgeCount = snapshotChanges.edges.added.length + snapshotChanges.edges.removed.length;
  return `<div class="change-summary-strip" aria-label="Snapshot change summary">
    <span><strong>${requirementChanges.length}</strong> requirement changes</span>
    <span><strong>${revised.length}</strong> source changes</span>
    <span><strong>${edgeCount}</strong> graph edge changes</span>
    <span><strong>${audit.summary.review}</strong> review items</span>
    <span><strong>${audit.summary.reject}</strong> blocked proposals</span>
  </div>`;
}

function render() {
  const result = caseResult(selectedId);
  const visible = visibleResults();
  app.setAttribute('aria-busy', 'false');
  app.innerHTML = `<header class="topbar">
    <a class="brand" href="#top" aria-label="Evidence Impact Lab home"><span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></span><span>Evidence Impact Lab</span></a>
    <div class="topbar-meta"><span class="local-pill"><span class="status-dot" aria-hidden="true"></span>Synthetic local review</span><a class="platform-link" href="https://rematiq.com/platform" target="_blank" rel="noreferrer">Problem reference <span aria-hidden="true">↗</span></a></div>
  </header>
  <div class="page-wrap" id="top">
    <section class="page-intro" aria-labelledby="page-title">
      <div><p class="eyebrow">Revision-aware regression review <span class="eyebrow-line"></span> ${escapeHTML(scenario.product)}</p><h1 id="page-title">Evidence impact<br><em>review queue</em></h1><p class="intro-copy">See what changed, follow the evidence path, and disposition proposed links before they move forward.</p></div>
      <div class="release-pair" aria-label="Compared release revisions"><div><span>Baseline</span><strong>${escapeHTML(scenario.baselineRevision)}</strong></div><span class="release-arrow" aria-hidden="true">→</span><div><span>Revised</span><strong>${escapeHTML(scenario.revisedRevision)}</strong></div></div>
    </section>
    ${renderChangeSummary()}
    <section class="workspace" aria-label="Evidence change workspace">
      <aside class="change-rail" aria-labelledby="queue-title">
        <div class="rail-heading"><div><p class="eyebrow">Impact set</p><h2 id="queue-title">Change list <span>${audit.results.length}</span></h2></div><button type="button" class="small-icon-button" data-clear-dispositions aria-label="Clear saved reviewer dispositions" title="Clear saved reviewer dispositions">↺</button></div>
        <label class="search-box"><span aria-hidden="true">⌕</span><span class="sr-only">Search changes</span><input type="search" id="change-search" value="${escapeHTML(searchQuery)}" placeholder="Find requirement or change"></label>
        <div class="filter-tabs" role="group" aria-label="Filter changes">
          <button type="button" data-filter="all" class="filter-tab${activeFilter === 'all' ? ' active' : ''}" aria-pressed="${activeFilter === 'all'}">All</button>
          <button type="button" data-filter="review" class="filter-tab${activeFilter === 'review' ? ' active' : ''}" aria-pressed="${activeFilter === 'review'}">Review <span>${audit.summary.review}</span></button>
          <button type="button" data-filter="blocked" class="filter-tab${activeFilter === 'blocked' ? ' active' : ''}" aria-pressed="${activeFilter === 'blocked'}">Blocked <span>${audit.summary.reject}</span></button>
          <button type="button" data-filter="unaffected" class="filter-tab${activeFilter === 'unaffected' ? ' active' : ''}" aria-pressed="${activeFilter === 'unaffected'}">Clear</button>
        </div>
        <ul class="change-list" aria-label="Requirement and evidence changes">${visible.length ? visible.map(renderListItem).join('') : `<li class="empty-list" role="status"><strong>No changes found</strong><span>Try another filter or search term.</span></li>`}</ul>
        <div class="rail-foot"><span class="legend-dot legend-review"></span>Review needed <span class="legend-dot legend-blocked"></span>Provenance blocked</div>
      </aside>
      <div class="detail-pane">${result ? renderInspector(result) : '<div class="empty-detail" role="status">Choose a change from the list.</div>'}</div>
    </section>
    <footer class="page-footer"><span>Fixture benchmark · deterministic rules · no model calls</span><span>Reviewer dispositions stay in this browser</span></footer>
  </div>`;

  bindEvents();
}

function bindEvents() {
  app.querySelectorAll('[data-select]').forEach((button) => {
    button.addEventListener('click', () => {
      selectedId = button.dataset.select;
      render();
    });
  });
  app.querySelectorAll('[data-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      activeFilter = button.dataset.filter;
      render();
    });
  });
  app.querySelector('#change-search')?.addEventListener('input', (event) => {
    searchQuery = event.currentTarget.value;
    const cursor = event.currentTarget.selectionStart;
    render();
    const input = app.querySelector('#change-search');
    input.focus();
    input.setSelectionRange(cursor, cursor);
  });
  app.querySelectorAll('[data-disposition]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.disposition;
      const result = caseResult(selectedId);
      if (action === 'approved' && result.decision === 'reject') return;
      dispositions = { ...dispositions, [selectedId]: { action, recordedAt: new Date().toISOString() } };
      try {
        localStorage.setItem(storageKey, JSON.stringify(dispositions));
      } catch {
        // The in-memory reviewer state still works when storage is disabled.
      }
      render();
    });
  });
  app.querySelector('[data-clear-dispositions]')?.addEventListener('click', () => {
    dispositions = {};
    try { localStorage.removeItem(storageKey); } catch { /* Keep the reset local to this page. */ }
    render();
  });
  app.querySelectorAll('[data-open-source]').forEach((button) => {
    button.addEventListener('click', () => openSource(button.dataset.openSource));
  });
}

async function openSource(which) {
  const result = caseResult(selectedId);
  const source = which === 'before' ? getBaselineDocument(result) : result.currentDocument;
  if (!source) return;
  const path = which === 'before' ? getBaselinePath(result) : result.proposedPath ?? result.proposal?.path ?? [];
  const sectionId = which === 'before' ? path.at(-1)?.split('#')[1] : result.link?.sectionId;
  const section = source.sections.find((item) => item.id === sectionId);
  const digest = await documentDigest(source);
  document.querySelector('#source-dialog-title').textContent = source.title;
  dialogContent.innerHTML = `<div class="source-meta"><span>${escapeHTML(source.id)}</span><span>${escapeHTML(source.revision)}</span></div>
    <p class="source-section-label">${section ? `§ ${escapeHTML(section.id)} · ${escapeHTML(section.heading)}` : 'Document sections'}</p>
    ${section ? `<p class="source-full-text">${escapeHTML(section.text)}</p>` : source.sections.map((item) => `<article class="source-full-section"><h3>§ ${escapeHTML(item.id)} · ${escapeHTML(item.heading)}</h3><p>${escapeHTML(item.text)}</p></article>`).join('')}
    <div class="digest-row"><span>Source digest</span><code>${escapeHTML(digest)}</code></div>`;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

document.querySelector('[data-close-dialog]')?.addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});

render();

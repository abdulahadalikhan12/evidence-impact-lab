# Evidence Impact Lab

[Live demo](https://abdulahadalikhan12.github.io/evidence-impact-lab/)

A small, dependency-free companion evaluator for revision-aware requirement and evidence graphs. It uses synthetic consumer-product QA and work-instruction records only. It contains no medical data, regulated claims, third-party datasets, or model API calls.

The project borrows a problem shape from [REMATIQ's public platform overview](https://rematiq.com/platform): source-linked requirements, traceable graph paths, and change-impact review. It is an independent demo and makes no claim of regulatory validation or equivalence to a production quality system.

## What it checks

- Exact source document revisions and reproducible SHA-256 checksums.
- Whether a citation excerpt is present verbatim in its named section.
- Whether every edge in a proposed requirement → control → document → section path exists in the revised graph.
- Whether an approval remains unchanged, needs human review, or must be rejected.
- Source revision changes, deleted evidence, relinked documents, low-confidence proposals, and provenance failures.

The browser and CLI both compute document fingerprints with Web Crypto. The fingerprint binds a document ID, its revision, and its section IDs, headings, and text. Record it when collecting the source and carry it with the proposal so the evaluator can verify the reference against the supplied snapshot.

## Run it

Requires Node.js 20 or newer; no install step or third-party packages.

```powershell
node --test
node cli.mjs benchmark
node cli.mjs benchmark --format json
node cli.mjs audit
node cli.mjs audit --format json
node server.mjs
```

Then open `http://127.0.0.1:4173`.

### Bring your own snapshots

```sh
node cli.mjs sample > scenario.json
node cli.mjs digest --input document.json
node cli.mjs audit --input scenario.json --format json
node cli.mjs benchmark --input scenario.json
```

The exported sample is the full input contract. Replace its baseline and revised snapshots with your own requirements, documents, and graph edges. Each case supplies one candidate link; add an expected decision and reason when using it as a benchmark. An audit can run without expected labels. Use one document record from either snapshot as the input to `digest`.

### CLI exit codes

- `0` — the benchmark matched its fixture expectations, or an audit found no review/rejection items.
- `1` — the benchmark expectations differ, or an audit contains at least one review or rejected item.
- `2` — invalid CLI input, unreadable data, or another execution error.

An audit with a non-zero result still prints the full decision report. This is intentional: downstream scripts can block a merge/release when human review remains.

## Review model

The evaluator checks whether a quote is present and whether its source and graph path are consistent. A reviewer judges whether the quote supports the requirement. New links, changed requirement wording or revisions, changed source content or revisions, changed graph paths, and low-confidence proposals go to review. Missing evidence, bad checksums, stale revisions, fabricated excerpts, and broken graph paths are blocked with a reason.

The benchmark is a fixture suite: each case is isolated and carries an expected decision and reason authored alongside the synthetic data. Passing it shows the implementation matches these fixtures, not that it is empirically validated on production QA systems.

## Browser review

The browser app provides a change list, graph paths, exact baseline/current section comparison, source inspection, and reviewer disposition controls. Dispositions are saved in that browser's local storage only; there is no API, account system, or server-side write.

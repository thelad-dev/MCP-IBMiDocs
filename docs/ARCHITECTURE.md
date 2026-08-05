# MCP IBM i Docs architecture

Language: **English** | [Deutsch](de/ARCHITECTURE.md)

```mermaid
flowchart LR
  A[Public IBM Docs] --> B[sync-ibm]
  R[Internal RDi bootstrap export] --> P[build-pack]
  B --> P
  P --> M[manifest.json]
  P --> S[ibmi-docs.sqlite + chunk_vectors]
  P --> N[raw/normalized]
  S --> MCP[stdio MCP server]
  M --> MCP
  N --> MCP
  MCP --> P1[Agent profile: assist only]
  MCP --> P2[Advanced profiles: resolve/search/read/sections/compile/retrieval-debug]
```

## Main components

- `src/repository/CorpusRepository.ts`: semantic retrieval, candidate selection, reading, and response composition.
- `src/repository/neuralEmbeddings.ts`: local-only load of the fine-tuned multilingual E5 Transformer and
  embedding generation for title/document path facets and combined content.
- `models/ibmi-e5-base-finetuned-v1/`: 768-dimensional E5-base bi-encoder with q8 ONNX weights,
  tokenizer, license, and training manifest. The
  ONNX is versioned in fragments under 100 MB. The release distributes them in a separate asset and
  `postinstall.cjs` streams download, verifies SHA-256, reconstructs the model, and installs the local cache; the question bank is not distributed.
- `src/repository/neuralQueryHead.ts` and `models/ibmi-neural-query-head-v1/`: mandatory residual MLP
  that projects each E5 query into document space. Trained end-to-end against
  the pack's 7,027 document vectors and validated by SHA-256; it contains no aliases, regex,
  intent classes, or legacy route.
- `models/ibmi-reranker-finetuned-v1/`: fine-tuned and quantized mMARCO MiniLM cross-encoder to jointly
  re-read the question and each candidate evidence.
- `src/repository/neuralReranker.ts`: local-only load and execution of the cross-encoder.
- `src/server.ts`: MCP tools/resources/prompts.
- `src/cli.ts`: query CLI, doctor, Data Pack installation, and build.
- `src/ingest/packBuilder.ts`: normalization, curation, structural chunking, and SQLite.
- `src/pack/dataPack.ts`: `.tgz` Data Pack installation/archiving.

## Internal v2 contract

`CorpusRepository` exposes a single asynchronous core: `search()` for low-level neural exploration
and `assist()` for one-shot response. There are no decorative synchronous routes or an alternative
exact-match engine. Language hint, code, and full linguistic units from a query are incorporated into bi-encoder and cross-encoder views.

Public inputs are bounded before reaching the Transformer: 16,000 characters for
question/query, 100,000 for code, and 256 for language, version, or category labels. The
tokenizer keeps its token truncation, but these limits prevent accidentally multiplying a multi-megabyte payload across several perspectives.

Vector candidates are cached with the SQLite physical and logical identity — device,
inode, sizes, times, and pack generation — and invalidated when it changes. Every
`normalized_text_path` route is validated against the Data Pack physical root, requires a regular file, and
includes protection against symlinks/junctions.

The installer streams downloads, limits bytes, rejects unsafe links/paths in tars, and
replaces packs/models with rollback. An owner/heartbeat lock prevents concurrent
installations; only its owner can release it.

Pack integrity does not end at `ibmi-docs.sqlite`: `runtime-assets.json` also publishes
`normalizedTreeSha256`, an aggregate hash of normalized paths and contents. An update
reuses the corpus only if version, SQLite, and all 7,027 texts match; if a file is missing or changed, it reinstalls the full pack atomically.

`quality-report` applies explicit thresholds on integrity, volume, exact duplicates, stub rate,
short documents, and minimum coverage per release. Therefore `quality:check` is a quality gate
and not a cosmetic alias of SQLite verification.

## Independence policy

The RDi endpoint serves only for bootstrap during development. It is not a runtime, installation, or public sync dependency.

`sync-ibm` is a CLI/build command for maintainers. The MCP tool `ibmi_docs_sync` is not registered
in user runtime unless the operator explicitly sets `IBMI_DOCS_TOOL_PROFILE=full` or
`maintainer` and also `IBMI_DOCS_ALLOW_NETWORK_SYNC=1`.

The default runtime profile is `agent` and registers only `ibmi_docs_assist`. It also does not advertise
diagnostic resources or prompts. The tool internally runs a permanent assembly between foundational E5 geometry and query→corpus projection, multi-facet retrieval, cross-encoder reranking, reading, and
relevance control. The public result contains a single text block with the final answer: it does not include
`structuredContent`, scores, IDs, plans, reads, or traces.

Internal diagnostic objects remain available for tests, CLI with `--debug-json`, and
`standard`, `full`, or `maintainer` profiles. This separation prevents a consuming agent from confusing
search telemetry with the requested technical answer.

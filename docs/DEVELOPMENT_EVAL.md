# Evaluation and development dataset with IBM i / AS400 question banks

Language: **English** | [Deutsch](de/DEVELOPMENT_EVAL.md)

This project includes a **development dataset** flow to validate and, later, prepare candidate pairs for fine-tuning the MCP semantic retriever.

## Design decision: external Q/A, not invented

For questions and answers we use **traceable external sources**: community banks, PDF contributed for QA, candidate public pages, and the Stack Exchange API.

We do not generate "ground truth" answers from the MCP's own corpus, because that would contaminate evaluation: if the MCP fails due to a documentary gap, we do not want to train it on an answer we fabricated and declare victory with cheap confetti.

Practical rule:

- **Evaluable Q/A**: must come from an external source with question and answer.
- **Synthetic pairs**, if created later: only serve as auxiliary retrieval signals or hard negatives; not as answer truth.
- **Fine-tuning**: before using a source for distributable training, review permission/license and keep attribution.

## Principles

- It is **for development, QA, and fine-tuning experimentation only**.
- It is not registered as an MCP tool.
- It is not installed as a runtime resource for end users.
- It is not part of the documentary Data Pack queried by `ibmi_docs_assist`.
- It does not replace IBM Docs or the official exported corpus; it helps find regressions, gaps, and real questions formulated by humans.
- Sources without verified license remain `devOnly` and are extracted only with `--include-unverified`.

## Main files

```text
tests/fixtures/question-bank.sources.json          # auditable source registry
tests/fixtures/dev-question-bank.sample.json       # small versioned fixture for examples
tests/fixtures/dev-question-bank.global.json       # historical development fixture
tests/fixtures/dev-question-bank.ibmiskills-cache.json # reproducible IBMiSkills curated cache
scripts/extract-question-bank.ts                   # extractor/consolidator
scripts/dev-question-bank-eval.ts                  # evaluation harness against the real MCP
data/eval/question-bank/                           # local Git-ignored outputs
data/eval/question-bank/cache/                     # Git-ignored local cache for external APIs
```

## Source registry

The registry `tests/fixtures/question-bank.sources.json` separates three source types:

| kind | Use | Example |
| --- | --- | --- |
| `fixture` | Curated, reproducible local cache | `ibmiskills-curated-cache` |
| `pdf` | Local PDF contributed for QA | `kupdf-master-question-bank` |
| `web` | Candidate public source | Go4AS400, InterviewBit, Adaface, etc. |
| `allinterview` | Community source with vote ranking | ALLInterview IBM AS400/RPG/DB400 |
| `stackexchange` | Real questions via public API | Stack Overflow tags/search IBM i |

Each source declares:

- `id`
- `kind`
- `sourceKind`
- `licenseStatus`
- `licenseNote`
- `redistributable`
- `devOnly`
- `urls` or `path`
- in `stackexchange`: `site`, `tags`, `searchQueries`, `maxPagesPerTag`, `maxPagesPerQuery`

Sources with `licenseStatus: "unknown"` are not extracted by default. They require `--include-unverified` and their results must stay in `data/eval/`.

The Stack Exchange source is `open-license` but `devOnly`; the extractor keeps URL, `questionId`, `answerId`, author, tags, and license note per case so we can audit attribution.

Mandatory policy for Stack Overflow / Stack Exchange:

- Prefer `accepted_answer_id` / `is_accepted` when it exists.
- If there is no accepted answer, choose the answer with the highest positive score.
- Do not accept unaccepted answers with score `0` or negative.
- Old caches without `selectionPolicy` metadata are filtered by `accepted=true` or `score>=1`, and must be refreshed with `--refresh-cache` when the API stops throttling.
- The extractor writes `selectionPolicy: "accepted-answer-first-else-top-positive-score"` in new Stack Exchange extractions.

## Local API source cache

`stackexchange`-type sources use local cache at:

```text
data/eval/question-bank/cache/<source-id>.cases.json
```

Reason:

- avoid burning API quota on every run;
- allow repeating local gates even when Stack Exchange is temporarily limited;
- keep heavy outputs out of the repo and out of npm;
- allow manual refresh when we want to renew the question pool.

To force an update from the internet:

```bash
npm run dataset:question-bank:refresh-cache
```

If the API responds with quota exhausted or temporary limit, the extractor must not break the entire generation if local cache exists; it uses cache by default unless `--refresh-cache` is requested.

## Rebuild trusted dataset

Use only confirmed sources or already accepted curated caches for development:

```bash
npm run dataset:question-bank:trusted
```

Expected local output:

```text
data/eval/question-bank/dev-question-bank.trusted.json
data/eval/question-bank/trusted-report.json
```

Reference local run before expanding Stack Exchange:

```text
total: 1626
evaluationEligible: 787
bySourceKind:
  ibmiskills-web: 295
  pdf: 1331
```

## Rebuild extended local dataset

Includes candidate public sources with license not yet verified:

```bash
npm run dataset:question-bank
```

Expected local output:

```text
data/eval/question-bank/dev-question-bank.full-local.json
data/eval/question-bank/full-local-report.json
```

Last reference local run:

```text
total: 2210
evaluationEligible: 1165
bySourceKind:
  pdf: 1331
  ibmiskills-web: 295
  go4as400-web: 140
  adaface-web: 109
  as400error-blogspot-web: 102
  multisoftvirtualacademy-web: 79
  interviewbit-web: 43
  mytectra-web: 41
  utkrusht-web: 40
  finalroundai-web: 17
  multisoft-web: 11
  nick-litten-web: 2
```

> Note: some candidate sources may fail due to TLS, anti-bot protection, or HTML changes. The extractor must not break the full flow for one failed source; it logs the failure and continues with the others.

Last reference local run after expanding external sources and Stack Exchange cache:

```text
total: 10416
evaluationEligible: 8612
bySourceKind:
  stackoverflow-api: 2571
  allinterview-web: 2426
  pdfcoffee-web: 2066
  pdf: 1338
  crowdforgeeks-web: 391
  as400error-blogspot-web: 330
  ibmiskills-web: 295
  go4as400-web: 262
  aired-web: 170
  adaface-web: 155
  multisoftvirtualacademy-web: 114
  mytectra-web: 61
  interviewbit-web: 58
  nick-litten-web: 46
  finalroundai-web: 46
  utkrusht-web: 44
  multisoft-web: 43
```

Local detail by source from the same run:

```text
allinterview-ibm-as400-family-broad   total=2426  eligible=2426
stackoverflow-ibmi-api                total=2571  eligible=2172
pdfcoffee-as400-question-previews     total=2066  eligible=1774
kupdf-master-question-bank            total=1338  eligible=566
crowdforgeeks-as400-family            total=391   eligible=382
as400error-blogspot-series            total=330   eligible=302
ibmiskills-curated-cache              total=295   eligible=295
aired-as400-series                    total=170   eligible=167
adaface-ibm-rpg                       total=155   eligible=125
go4as400-faq                          total=262   eligible=92
```

Historical run before the broad expansion:

```text
total: 5055
evaluationEligible: 3330
bySourceKind:
  stackoverflow-api: 2824
  pdf: 1331
  ibmiskills-web: 295
  go4as400-web: 140
  adaface-web: 109
  as400error-blogspot-web: 102
  multisoftvirtualacademy-web: 79
  interviewbit-web: 44
  mytectra-web: 41
  utkrusht-web: 40
  finalroundai-web: 20
  nick-litten-web: 12
  aired-web: 7
  multisoft-web: 11
```

Honest reading of the numbers:

- The minimum of **8K eligible cases** for local QA/experimental fine-tuning is already exceeded.
- The goal of **10K total traceable cases** is also exceeded.
- Do not fill gaps with generated answers.
- If a public source is down, expired, or protected, keep it as a candidate but report the gap.

## Rebuild external dataset without PDF

When we want to measure only questions extracted from the internet, without the local PDF:

```bash
npm run dataset:question-bank:external
```

Local output:

```text
data/eval/question-bank/dev-question-bank.external-local.json
data/eval/question-bank/external-local-report.json
```

Variant with only confirmed/open external sources, without `unknown` candidates:

```bash
npm run dataset:question-bank:trusted-external
```

## 5K/10K expansion goal

The operational goal is:

1. **Useful minimum**: 5K real or traceable Q/A cases.
2. **Preferred goal**: 10K real or near-real Q/A cases.
3. **Quality criterion**: do not sacrifice traceability for volume.
4. **If we do not reach 5K with reliable external answers**, report it as a source gap, do not fill with generated answers.
5. **Gate rotation**: 100-question tests must take changing samples from the global external case pool.

Current expanded external sources:

- IBMiSkills.
- Local PDF contributed for QA.
- Go4AS400.
- AS400 and SQL Tricks, expanded series, currently may fail due to availability/certificate/domain.
- Stack Overflow via Stack Exchange API (`ibm-midrange`, `rpgle`, `db2-400` + IBM i searches), with accepted/top-positive policy.
- ALLInterview IBM AS400/RPG400/COBOL400/DB400/COOLPLEX as unverified devOnly candidate, sorted by community feedback.
- CrowdforGeeks AS400/IBM AS400/IBM RPG/RPGLE/CL400 as unverified candidate, using plain HTTP because HTTPS fails on certificate.
- Nick Litten AS400/CL as unverified candidate.
- PDFCoffee public previews as unverified candidate.
- InterviewBit, Multisoft, Adaface, AS400Error Blogspot, Aired, Utkrusht, FinalRoundAI, and other already registered candidates.

## Evaluate the MCP with real questions

The harness starts the compiled server over `stdio` and calls the public tool
`ibmi_docs_assist`, exactly like an end-user MCP client:

```bash
npm run eval:question-bank
```

With extended local dataset:

### PowerShell

```powershell
npx tsx scripts/dev-question-bank-eval.ts `
  --fixture data/eval/question-bank/dev-question-bank.full-local.json `
  --pack data/pack `
  --sample-size 300 `
  --random-sample `
  --min-pass-rate 0.95 `
  --out data/eval/question-bank/eval-report.json
```

### Bash

```bash
npx tsx scripts/dev-question-bank-eval.ts \
  --fixture data/eval/question-bank/dev-question-bank.full-local.json \
  --pack data/pack \
  --sample-size 300 \
  --random-sample \
  --min-pass-rate 0.95 \
  --out data/eval/question-bank/eval-report.json
```

## What the harness measures

Automation first checks the observable contract:

- exactly one public text block;
- absence of `structuredContent`, scores, IDs, plans, or internal labels;
- non-empty response and absence of known tangential terms from the fixture;
- presence of expected signals as regression help, never as definitive semantic judge.

The automated per-case threshold is `0.85` and the mandatory aggregate gate requires at least `95%` of
cases passed. Those numbers do not turn textual comparison into reasoning: after each
large batch, the maintainer must conceptually review failures and a sample of passes,
comparing the meaning of the public response against ground truth.

The report is saved in `data/eval/` and is not published. Measuring a private
`CorpusRepository` API and declaring the end-user MCP works is not allowed: it would approve at double risk and
send the holder to production. Small theater, but not a test.

We are not trying to memorize interview banks. We want to detect when the MCP goes on a tourist trip to Narnia instead of retrieving the correct evidence.

## Full Transformer fine-tuning

Runtime uses `models/ibmi-e5-base-finetuned-v1`: a q8 ONNX export of
`intfloat/multilingual-e5-base` with 768 dimensions, whose weights were tuned end-to-end
with 6,000 IBM i pairs. A second model in `models/ibmi-reranker-finetuned-v1` jointly re-reads question and
evidence before composing the answer.
Query output also passes through `models/ibmi-neural-query-head-v1`, a residual MLP trained
against the 7,027 real document vectors. Runtime always keeps foundational E5 geometry as a second neural coverage view; it is not a legacy route and does not use textual matching.
The global fixture is excluded by ID, question signature, and question/answer signature; validation
selects the checkpoint and the rest opens once as a final blind test.

Pre-quantization result on blind holdout:

- MRR@10: `0.4951` → `0.6233`;
- top-1: `41.01%` → `51.56%`;
- top-5: `60.67%` → `77.22%`;
- top-10: `69.30%` → `84.65%`.

Loss is symmetric `MultipleNegativesRankingLoss` (`query_to_doc` + `doc_to_query`) and batches
use `NO_DUPLICATES`. To reproduce in a Python environment with PyTorch/Sentence Transformers:

### PowerShell

```powershell
python -m venv .tmp/finetune-venv
.\.tmp\finetune-venv\Scripts\Activate.ps1
python -m pip install torch sentence-transformers datasets accelerate `
  "optimum[onnxruntime]" onnx onnxruntime
npm run train:embedding:finetune
npm run train:embedding:export
npm run train:query-head
```

### Bash

```bash
python -m venv .tmp/finetune-venv
source .tmp/finetune-venv/bin/activate
python -m pip install torch sentence-transformers datasets accelerate \
  "optimum[onnxruntime]" onnx onnxruntime
npm run train:embedding:finetune
npm run train:embedding:export
npm run train:query-head
```

Checkpoints, datasets, and full reports remain in `.tmp/` or `data/eval/`. Only the
quantized ONNX model, its tokenizer, and `model-manifest.json` are versioned after beating the baseline,
rebuilding the corpus, and passing the end-to-end MCP gate.

## Future neural improvement lines

The consolidated dataset can feed these work lines:

1. **Query pairs**: community question → correctly retrieved IBM i documents/chunks.
2. **Hard negatives**: question → similar but wrong documents, to teach the model not to confuse them.
3. **Contrastive reranking**: question → direct passage vs thematically close but insufficient passages.

No intent classes, anchor dictionaries, or per-command rules are maintained at runtime. Future
training must improve semantic space and reranking without reintroducing literal matching
disguised as intelligence.

Before using any source for distributable fine-tuning:

- confirm license or permission;
- keep evidence of permission;
- mark `redistributable: true` only when appropriate;
- avoid uploading full content from `unknown` sources to the repo or npm.

## Commit policy

Versioned:

- source registry;
- small/curated fixtures that already exist;
- extraction/evaluation scripts;
- flow documentation.

Not versioned:

- `data/eval/`;
- locally generated reports;
- full dumps from sources without permission;
- external PDFs;
- credentials, cookies, or anti-bot bypasses.

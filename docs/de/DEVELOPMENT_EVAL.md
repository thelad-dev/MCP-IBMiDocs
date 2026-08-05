Language: [English](../DEVELOPMENT_EVAL.md) | **Deutsch**

# Evaluation und Entwicklungs-Dataset mit IBM-i-/AS400-Question-Banks

Dieses Projekt enthält einen **Entwicklungs-Dataset**-Workflow zur Validierung und später zur Vorbereitung von Kandidatenpaaren für Fine-Tuning des semantischen Retrievers des MCP.

## Designentscheidung: externes Q/A, nicht erfunden

Für Fragen und Antworten nutzen wir **nachverfolgbare externe Quellen**: Community-Question-Banks, für QA bereitgestelltes PDF, öffentliche Kandidatenseiten und die Stack-Exchange-API.

Wir erzeugen keine „Ground-Truth“-Antworten aus dem eigenen MCP-Corpus, weil das die Evaluation verunreinigt: Scheitert der MCP an einer dokumentarischen Lücke, wollen wir ihn nicht mit einer von uns fabrizierten Antwort trainieren und den Sieg feiern.

Praktische Regel:

- **Evaluierbares Q/A**: muss aus externer Quelle mit Frage und Antwort stammen.
- **Synthetische Paare**, falls später erzeugt: nur als Hilfssignale für Retrieval oder Hard Negatives; nicht als Antwortwahrheit.
- **Fine-Tuning**: vor Nutzung einer Quelle für verteilbares Training Lizenz/Erlaubnis prüfen und Attribution bewahren.

## Prinzipien

- **Nur für Entwicklung, QA und Fine-Tuning-Experimente**.
- Wird nicht als MCP-Tool registriert.
- Wird Endnutzern nicht als Runtime-Ressource installiert.
- Gehört nicht zum dokumentarischen Data Pack, den `ibmi_docs_assist` abfragt.
- Ersetzt weder IBM Docs noch den offiziellen exportierten Corpus; dient der Erkennung von Regressionen, Lücken und echten menschlichen Fragen.
- Quellen ohne verifizierte Lizenz bleiben `devOnly` und werden nur mit `--include-unverified` extrahiert.

## Hauptdateien

```text
tests/fixtures/question-bank.sources.json          # auditierbares Quellen-Registry
tests/fixtures/dev-question-bank.sample.json       # kleines versioniertes Fixture für Beispiele
tests/fixtures/dev-question-bank.global.json       # historisches Entwicklungs-Fixture
tests/fixtures/dev-question-bank.ibmiskills-cache.json # reproduzierbarer IBMiSkills-Cache
scripts/extract-question-bank.ts                   # Extraktor/Konsolidierer
scripts/dev-question-bank-eval.ts                  # Evaluations-Harness gegen echten MCP
data/eval/question-bank/                           # lokale Git-ignorierte Ausgaben
data/eval/question-bank/cache/                     # lokaler ignoriierter Cache für externe APIs
```

## Quellen-Registry

Das Registry `tests/fixtures/question-bank.sources.json` trennt drei Quellentypen:

| kind | Verwendung | Beispiel |
| --- | --- | --- |
| `fixture` | Lokaler kuratierter reproduzierbarer Cache | `ibmiskills-curated-cache` |
| `pdf` | Lokal für QA bereitgestelltes PDF | `kupdf-master-question-bank` |
| `web` | Öffentliche Kandidatenquelle | Go4AS400, InterviewBit, Adaface, etc. |
| `allinterview` | Community-Quelle mit Vote-Ranking | ALLInterview IBM AS400/RPG/DB400 |
| `stackexchange` | Echte Fragen über öffentliche API | Stack Overflow tags/search IBM i |

Jede Quelle deklariert:

- `id`
- `kind`
- `sourceKind`
- `licenseStatus`
- `licenseNote`
- `redistributable`
- `devOnly`
- `urls` oder `path`
- bei `stackexchange`: `site`, `tags`, `searchQueries`, `maxPagesPerTag`, `maxPagesPerQuery`

Quellen mit `licenseStatus: "unknown"` werden standardmäßig nicht extrahiert. Sie brauchen `--include-unverified`; Ergebnisse gehören nach `data/eval/`.

Die Stack-Exchange-Quelle ist `open-license`, aber `devOnly`; der Extraktor bewahrt URL, `questionId`, `answerId`, Autor, Tags und Lizenznotiz pro Fall zur Attribution-Auditierung.

Verbindliche Richtlinie für Stack Overflow / Stack Exchange:

- `accepted_answer_id` / `is_accepted` hat Priorität, wenn vorhanden.
- Ohne akzeptierte Antwort wird die Antwort mit höchstem positivem Score gewählt.
- Nicht akzeptierte Antworten mit Score `0` oder negativ werden nicht akzeptiert.
- Alte Caches ohne `selectionPolicy`-Metadaten werden per `accepted=true` oder `score>=1` gefiltert und sollten bei Wegfall des API-Throttles mit `--refresh-cache` erneuert werden.
- Der Extraktor schreibt `selectionPolicy: "accepted-answer-first-else-top-positive-score"` in neue Stack-Exchange-Extraktionen.

## Lokaler API-Quellen-Cache

Quellen vom Typ `stackexchange` nutzen lokalen Cache unter:

```text
data/eval/question-bank/cache/<source-id>.cases.json
```

Gründe:

- API-Kontingent nicht bei jedem Lauf verbrennen;
- lokale Gates auch bei temporär limitiertem Stack Exchange wiederholen;
- schwere Ausgaben außerhalb von Repo und npm halten;
- manuelles Refresh, wenn die Question Bank erneuert werden soll.

Zum erzwungenen Update aus dem Internet:

```bash
npm run dataset:question-bank:refresh-cache
```

Bei erschöpfter API-Quota oder temporärem Limit darf der Extraktor die gesamte Generierung nicht abbrechen, wenn lokaler Cache existiert; Standard ist Cache, außer `--refresh-cache` wird verlangt.

## Vertrauenswürdiges Dataset neu aufbauen

Nur bestätigte Quellen oder bereits akzeptierte kuratierte Caches für Entwicklung:

```bash
npm run dataset:question-bank:trusted
```

Erwartete lokale Ausgabe:

```text
data/eval/question-bank/dev-question-bank.trusted.json
data/eval/question-bank/trusted-report.json
```

Referenz-Laufergebnis vor Erweiterung von Stack Exchange:

```text
total: 1626
evaluationEligible: 787
bySourceKind:
  ibmiskills-web: 295
  pdf: 1331
```

## Erweitertes lokales Dataset neu aufbauen

Enthält öffentliche Kandidatenquellen mit noch unverifizierter Lizenz:

```bash
npm run dataset:question-bank
```

Erwartete lokale Ausgabe:

```text
data/eval/question-bank/dev-question-bank.full-local.json
data/eval/question-bank/full-local-report.json
```

Letztes Referenz-Laufergebnis:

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

> Hinweis: Einige Kandidatenquellen können wegen TLS, Anti-Bot-Schutz oder HTML-Änderungen scheitern. Der Extraktor bricht den Gesamtfluss wegen einer ausgefallenen Quelle nicht ab; er protokolliert den Fehler und fährt mit den übrigen fort.

Letztes Referenz-Laufergebnis nach Erweiterung externer Quellen und Stack-Exchange-Cache:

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

Lokales Detail derselben Ausführung pro Quelle:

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

Historisches Referenz-Laufergebnis vor breiter Expansion:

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

Ehrliche Lesart der Zahlen:

- Das Minimum von **8K evaluierbaren Fällen** für lokale QA/experimentelles Fine-Tuning ist überschritten.
- Auch das Ziel von **10K nachverfolgbaren Gesamtfällen** ist erreicht.
- Die Lücke darf nicht mit generierten Antworten aufgefüllt werden.
- Fällt eine öffentliche Quelle aus, abläuft oder ist geschützt, bleibt sie Kandidat, die Lücke wird gemeldet.

## Externes Dataset ohne PDF neu aufbauen

Zum Messen nur internetextrahierter Fragen ohne lokales PDF:

```bash
npm run dataset:question-bank:external
```

Lokale Ausgabe:

```text
data/eval/question-bank/dev-question-bank.external-local.json
data/eval/question-bank/external-local-report.json
```

Variante nur mit bestätigten/offenen externen Quellen, ohne `unknown`-Kandidaten:

```bash
npm run dataset:question-bank:trusted-external
```

## Expansionsziel 5K/10K

Operatives Ziel:

1. **Mindest-Nutzen**: 5K echte oder nachverfolgbare Q/A-Fälle.
2. **Bevorzugtes Ziel**: 10K echte oder nahezu echte Q/A-Fälle.
3. **Qualitätskriterium**: Nachverfolgbarkeit nicht für Volumen opfern.
4. **Unter 5K mit verlässlichen externen Antworten**: als Quellenlücke melden, nicht mit generierten Antworten füllen.
5. **Gate-Rotation**: 100-Fragen-Tests sollen wechselnde Stichproben aus dem globalen externen Fallpool ziehen.

Aktuell erweiterte externe Quellen:

- IBMiSkills.
- Lokal für QA bereitgestelltes PDF.
- Go4AS400.
- AS400 and SQL Tricks, erweiterte Serie, kann derzeit wegen Verfügbarkeit/Zertifikat/Domäne scheitern.
- Stack Overflow über Stack-Exchange-API (`ibm-midrange`, `rpgle`, `db2-400` + IBM-i-Suchen), mit accepted/top-positive-Richtlinie.
- ALLInterview IBM AS400/RPG400/COBOL400/DB400/COOLPLEX als unverifizierter devOnly-Kandidat, sortiert nach Community-Feedback.
- CrowdforGeeks AS400/IBM AS400/IBM RPG/RPGLE/CL400 als unverifizierter Kandidat, HTTP statt HTTPS wegen Zertifikatsfehler.
- Nick Litten AS400/CL als unverifizierter Kandidat.
- PDFCoffee-öffentliche Previews als unverifizierter Kandidat.
- InterviewBit, Multisoft, Adaface, AS400Error Blogspot, Aired, Utkrusht, FinalRoundAI und weitere registrierte Kandidaten.

## MCP mit echten Fragen evaluieren

Der Harness startet den kompilierten Server über `stdio` und ruft die öffentliche Tool
`ibmi_docs_assist` auf, genau wie ein MCP-Nutzer-Client:

```bash
npm run eval:question-bank
```

Mit erweitertem lokalem Dataset:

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

## Was der Harness misst

Die Automatisierung prüft zuerst den beobachtbaren Vertrag:

- genau ein öffentlicher Textblock;
- kein `structuredContent`, Scores, IDs, Pläne oder interne Labels;
- nicht-leere Antwort und Abwesenheit bekannter tangentialer Begriffe aus dem Fixture;
- erwartete Signale als Regressionshilfe, nie als endgültiger semantischer Richter.

Der automatisierte Schwellenwert pro Fall ist `0.85`; das aggregierte Gate verlangt mindestens `95%`
bestandene Fälle. Diese Zahlen machen aus Textvergleich kein Reasoning: Nach jedem
größeren Batch muss der Maintainer Fehler und eine Stichprobe der Bestandenen konzeptionell prüfen
und die Bedeutung der öffentlichen Antwort gegen Ground Truth vergleichen.

Der Report landet in `data/eval/` und wird nicht veröffentlicht. Eine private
`CorpusRepository`-API zu messen und zu behaupten, der Nutzer-MCP funktioniere, ist verboten: Das wäre Doppelrisiko und
Produktionsfreigabe ohne echte Prüfung.

Ziel ist nicht, Interview-Banks auswendig zu lernen, sondern zu erkennen, wann der MCP touristisch durch Narnia wandert statt die richtige Evidenz zu holen.

## Vollständiges Transformer-Fine-Tuning

Die Runtime nutzt `models/ibmi-e5-base-finetuned-v1`: eine q8-ONNX-Exportierung von
`intfloat/multilingual-e5-base` mit 768 Dimensionen, deren Gewichte end-to-end mit 6.000 IBM-i-Paaren angepasst wurden. Ein zweites Modell in `models/ibmi-reranker-finetuned-v1` liest Frage und
Evidenz gemeinsam, bevor die Antwort komponiert wird.
Die Query-Ausgabe durchläuft zusätzlich `models/ibmi-neural-query-head-v1`, einen residualen MLP, trainiert
gegen die 7.027 echten Dokumentvektoren. Die Runtime behält immer die fundamentale E5-Geometrie als zweite neuronale Coverage-Sicht; keine Legacy-Route und kein textuelles Matching.
Das globale Fixture wird per ID, Frage-Signatur und Frage/Antwort-Signatur ausgeschlossen; Validierung
wählt den Checkpoint, der Rest wird einmal als blinder Finaltest geöffnet.

Ergebnis vor Quantisierung im blinden Holdout:

- MRR@10: `0.4951` → `0.6233`;
- top-1: `41.01%` → `51.56%`;
- top-5: `60.67%` → `77.22%`;
- top-10: `69.30%` → `84.65%`.

Die Loss ist symmetrisches `MultipleNegativesRankingLoss` (`query_to_doc` + `doc_to_query`); Batches
nutzen `NO_DUPLICATES`. Reproduktion in Python mit PyTorch/Sentence Transformers:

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

Checkpoints, Datasets und vollständige Reports bleiben in `.tmp/` oder `data/eval/`. Versioniert wird nur
das quantisierte ONNX-Modell, sein Tokenizer und `model-manifest.json` nach Baseline-Übertreffung,
Corpus-Rebuild und bestandenem End-to-End-MCP-Gate.

## Zukünftige neuronale Verbesserungslinien

Das konsolidierte Dataset kann diese Arbeit speisen:

1. **Query pairs**: Community-Frage → korrekt abgerufene IBM-i-Dokumente/Chunks.
2. **Hard negatives**: Frage → ähnliche aber falsche Dokumente, damit das Modell nicht verwechselt.
3. **Kontrastives Reranking**: Frage → direkter Passage vs. thematisch nahe aber unzureichende Passagen.

Es werden keine Intent-Klassen, Anker-Wörterbücher oder Befehlsregeln im Runtime gehalten. Zukünftiges Training soll den semantischen Raum und Reranking verbessern, ohne wörtliches Matching
als Intelligenz zu tarnen.

Vor Nutzung einer Quelle für verteilbares Fine-Tuning:

- Lizenz oder Erlaubnis bestätigen;
- Erlaubnisbeleg aufbewahren;
- `redistributable: true` nur setzen, wenn zutreffend;
- vollständigen Inhalt von `unknown`-Quellen nicht ins Repo oder npm hochladen.

## Commit-Richtlinie

Versioniert wird:

- Quellen-Registry;
- kleine/kuratierte bestehende Fixtures;
- Extraktions-/Evaluations-Skripte;
- Dokumentation des Workflows.

Nicht versioniert:

- `data/eval/`;
- lokal generierte Reports;
- vollständige Dumps ohne Erlaubnis;
- externe PDFs;
- Credentials, Cookies oder Anti-Bot-Bypasses.

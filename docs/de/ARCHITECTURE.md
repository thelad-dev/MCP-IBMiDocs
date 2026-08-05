Language: [English](../ARCHITECTURE.md) | **Deutsch**

# Architektur MCP IBM i Docs

```mermaid
flowchart LR
  A[Öffentliches IBM Docs] --> B[sync-ibm]
  R[Interner RDi-Export Bootstrap] --> P[build-pack]
  B --> P
  P --> M[manifest.json]
  P --> S[ibmi-docs.sqlite + chunk_vectors]
  P --> N[raw/normalized]
  S --> MCP[stdio MCP-Server]
  M --> MCP
  N --> MCP
  MCP --> P1[Profil agent: nur assist]
  MCP --> P2[Erweiterte Profile: resolve/search/read/sections/compile/retrieval-debug]
```

## Hauptkomponenten

- `src/repository/CorpusRepository.ts`: semantisches Retrieval, Kandidatenauswahl, Lesen und Antwortkomposition.
- `src/repository/neuralEmbeddings.ts`: local-only-Laden des feinjustierten mehrsprachigen E5-Transformers und
  Embedding-Generierung für Facetten von Titel/Dokumentpfad und kombiniertem Inhalt.
- `models/ibmi-e5-base-finetuned-v1/`: E5-base-Bi-Encoder mit 768 Dimensionen, q8-ONNX-Gewichte,
  Tokenizer, Lizenz und Trainings-Manifest. Das
  ONNX wird in Fragmenten unter 100 MB versioniert. Das Release verteilt sie als separates Asset;
  `postinstall.cjs` lädt per Streaming, prüft SHA-256, rekonstruiert das Modell und installiert den lokalen Cache; die Question Bank wird nicht verteilt.
- `src/repository/neuralQueryHead.ts` und `models/ibmi-neural-query-head-v1/`: obligatorischer residualer MLP,
  der jede E5-Query in den dokumentarischen Raum projiziert. End-to-end gegen
  die 7.027 Dokumentvektoren des Packs trainiert und per SHA-256 validiert; keine Aliases, Regex,
  Intent-Klassen oder Legacy-Route.
- `models/ibmi-reranker-finetuned-v1/`: feinjustierter und quantisierter mMARCO-MiniLM-Cross-Encoder zum gemeinsamen
  Durchlesen von Frage und Kandidaten-Evidenz.
- `src/repository/neuralReranker.ts`: local-only-Laden und Ausführung des Cross-Encoders.
- `src/server.ts`: MCP-Tools/Ressourcen/Prompts.
- `src/cli.ts`: CLI für Abfragen, doctor, Data-Pack-Installation und Build.
- `src/ingest/packBuilder.ts`: Normalisierung, Kuratierung, strukturelles Chunking und SQLite.
- `src/pack/dataPack.ts`: Installation/Archivierung von `.tgz`-Data-Packs.

## Interner v2-Vertrag

`CorpusRepository` exponiert einen einzigen asynchronen Kern: `search()` für neuronale Low-Level-Exploration und `assist()` für One-Shot-Antworten. Es gibt keine dekorativen synchronen Routen und keinen alternativen Motor per exakter Übereinstimmung. Sprach-Hint, Code und vollständige sprachliche Einheiten einer Query fließen in die Sichten von Bi-Encoder und Cross-Encoder ein.

Öffentliche Eingaben werden vor dem Transformer begrenzt: 16.000 Zeichen für Frage/Query, 100.000 für Code und 256 für Sprach-, Versions- oder Kategorie-Labels. Der
Tokenizer behält sein Token-Truncation, diese Limits verhindern aber mehrfache Perspektiven auf versehentliche Multi-Megabyte-Payloads.

Vektorielle Kandidaten werden mit der physischen und logischen Identität der SQLite gecacht — Device,
Inode, Größen, Zeiten und Pack-Generation — und bei Änderung invalidiert. Jeder
`normalized_text_path` wird gegen die physische Data-Pack-Wurzel validiert, muss reguläre Datei sein und
enthält Schutz vor Symlinks/Junctions.

Der Installer lädt per Streaming, begrenzt Bytes, lehnt unsichere Links/Pfade in tars ab und
ersetzt Packs/Modelle mit Rollback. Ein Lock mit Owner und Heartbeat verhindert parallele Installationen; nur der Owner kann ihn freigeben.

Pack-Integrität endet nicht bei `ibmi-docs.sqlite`: `runtime-assets.json` veröffentlicht auch
`normalizedTreeSha256`, einen aggregierten Hash normalisierter Pfade und Inhalte. Ein Update
wiederverwendet den Corpus nur, wenn Version, SQLite und alle 7.027 Texte übereinstimmen; fehlt oder ändert sich eine Datei, wird das komplette Pack atomisch neu installiert.

`quality-report` wendet explizite Schwellen auf Integrität, Volumen, exakte Duplikate, Stub-Rate,
kurze Dokumente und Mindest-Coverage pro Release an. Daher ist `quality:check` ein Qualitäts-Gate
und kein kosmetischer Alias der SQLite-Prüfung.

## Unabhängigkeitsrichtlinie

Der RDi-Endpunkt dient nur Bootstrap in der Entwicklung. Er ist keine Runtime-, Installations- oder öffentliche Sync-Abhängigkeit.

`sync-ibm` ist ein CLI/Build-Befehl für Maintainer. Die MCP-Tool `ibmi_docs_sync` wird im Nutzer-Runtime nicht registriert,
außer der Operator setzt explizit `IBMI_DOCS_TOOL_PROFILE=full` oder
`maintainer` und zusätzlich `IBMI_DOCS_ALLOW_NETWORK_SYNC=1`.

Das Standard-Runtime-Profil ist `agent` und registriert ausschließlich `ibmi_docs_assist`. Es kündigt auch keine
diagnostischen Ressourcen oder Prompts an. Die Tool führt intern eine permanente Kombination aus
fundamentaler E5-Geometrie und query→corpus-Projektion, Multi-Facet-Retrieval, Cross-Encoder-Reranking, Lesen und
Relevanzprüfung aus. Das öffentliche Ergebnis ist ein einziger Textblock mit der finalen Antwort: kein
`structuredContent`, Scores, IDs, Pläne, Lesungen oder Traces.

Interne Diagnoseobjekte bleiben für Tests, CLI mit `--debug-json` und Profile
`standard`, `full` oder `maintainer` verfügbar. Diese Trennung verhindert, dass ein konsumierender Agent
Such-Telemetrie mit der angefragten technischen Antwort verwechselt.

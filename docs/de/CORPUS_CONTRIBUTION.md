Language: [English](../CORPUS_CONTRIBUTION.md) | **Deutsch**

# Corpus-Beitrags-Workflow

Dieses Projekt akzeptiert Corpus-Verbesserungen, wenn sie nachverfolgbar, weiterverbreitbar und nützlich für IBM-i-/AS400-Entwicklung sind. Keine lokalen Endpunkte, Credentials, private Dumps oder Material senden, dessen Weiterverbreitung nicht begründet werden kann.

## Erwartete Struktur

Ein dokumentarischer Beitrag muss enthalten:

```text
manifest.json
raw/
normalized/
```

Jedes Dokument im Manifest braucht mindestens:

- `id`
- `title`
- `sourceKind`
- `canonicalUrl`
- `category`
- `version`
- `rawHtmlPath`
- `normalizedTextPath`
- `sha256`

## Lokale Validierung

### PowerShell

```powershell
node dist/src/cli.js pack lint-contribution --input .\mi-corpus
node dist/src/cli.js build-pack --input data --out data/pack
node dist/src/cli.js pack verify --pack data/pack
npm run bench:golden
```

### Bash

```bash
node dist/src/cli.js pack lint-contribution --input ./mi-corpus
node dist/src/cli.js build-pack --input data --out data/pack
node dist/src/cli.js pack verify --pack data/pack
npm run bench:golden
```

## Praktische Regeln

- Kein `127.0.0.1`, `localhost`, `52070` oder RDi/Eclipse-Help-Pfade als Runtime-Anforderung.
- Bestehende Kategorien bevorzugen: `ile-rpg`, `cl-clle`, `dds`, `sql-db2-for-i`, `mensajes-rnf`, `ile-cobol`, `ile-c-cpp`.
- Vollständigen normalisierten Text bevorzugen, nicht nur Index oder TOC.
- Öffentliche kanonische URL beibehalten, wenn vorhanden.
- Bei Redirect oder sehr kurzer Indexseite in Notizen markieren oder vermeiden, dass sie Hauptevidenz wird.

## Vor dem PR prüfen

1. `npm run build`
2. `npm test`
3. `npm run smoke`
4. `npm run pack:validate`
5. `npm run bench:golden`

Fällt der Benchmark, Erklärung und betroffene Queries beifügen. Agenten hassen stille Regressionen; wir auch, nur mit Kaffee.
